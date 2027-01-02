import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Rule, Trigger } from '../../engine/types';
import {
	event,
	findingChoice,
	logEntry,
	occurrence,
	occurrenceLine,
	program,
	programItem,
	programRun,
	programStep,
	rainReading,
	task
} from '../db/schema';
import { modules, type LineChange, type ModuleRegistry } from '../engine/modules';
import { setupTestDb } from '../testing/db';
import { testModule } from '../testing/engine-module';
import { keep } from './choices';
import { ensureYardEvents } from './events';
import { correctLine, markDone, markSkipped, putBack } from './lines';
import { listLog } from './log';
import { addItem, addStep, createProgram, deleteItem, deleteStep, updateItem } from './programs';
import { storeRain } from './rain';
import { layOutAll, readRun } from './runs';
import {
	completeTask,
	createTask,
	deleteTask,
	getTask,
	reopenTask,
	rescheduleTask,
	skipTask,
	updateTask
} from './tasks';
import { saveYard } from './yard';

let t: Awaited<ReturnType<typeof setupTestDb>>;
let registry: ModuleRegistry;
let changes: LineChange[];
let p: { id: string };
let stepId: string;
let itemA: string;
let itemB: string;
let occurrenceId: string;
let taskId: string;
let aOnA: string;
let aOnB: string;
let bOnA: string;

beforeAll(async () => {
	t = await setupTestDb();
	await saveYard(t.ctx(), {
		name: 'Home',
		placeName: 'Columbia, South Carolina',
		latitude: 34.0,
		longitude: -81.03,
		timeZone: 'America/New_York',
		hardinessZone: '8b',
		lastSpringFrost: '03-20',
		firstFallFrost: '11-10'
	});
});
beforeEach(async () => {
	await t.db.delete(logEntry);
	await t.db.delete(findingChoice);
	await t.db.delete(occurrence);
	await t.db.delete(task);
	await t.db.delete(programRun);
	await t.db.delete(programItem);
	await t.db.delete(programStep);
	await t.db.delete(program);
	await t.db.delete(rainReading);
	await t.db.delete(event);
	await ensureYardEvents(t.ctx(), 2027);
	await ensureYardEvents(t.ctx(), 2028);
	use();

	p = await createProgram(t.ctx(), { module: 'test', name: 'Lawn' });
	const step = await addStep(t.ctx(), p.id, { trigger: on('03-14') });
	stepId = step.id;
	itemA = (await newItem(stepId, 'a', ['A', 'B'], 2)).id;
	itemB = (await newItem(stepId, 'b', ['A'], 0, ['late'])).id;
	const next = await addStep(t.ctx(), p.id, {
		trigger: { kind: 'after', stepId, minDays: 28, maxDays: 42 }
	});
	await newItem(next.id, 'c', ['A']);

	const first = await theStep();
	occurrenceId = first.id;
	taskId = first.taskId!;
	[aOnA, aOnB, bOnA] = first.lines.map((line) => line.id);
});
afterAll(async () => {
	delete modules.test;
	await t?.drop();
});

/** Registers the test module afresh, since a task has no registry to pass on. */
function use(...rules: Rule[]) {
	({ registry, changes } = testModule({ rules }));
	modules.test = registry.test;
}

const on = (day: string): Trigger => ({ kind: 'date', on: day, windowDays: 14 });
const newItem = (step: string, label: string, subjects: string[], n = 0, tags: string[] = []) =>
	addItem(t.ctx(), step, {
		payload: { label, subjects, tags, adds: n ? [{ measure: 'n', amount: n }] : [] }
	});

const rule = { key: 'r', reason: 'Not now.', sourceUrl: 'https://example.com/rule' };
/** Leaves item b out: it belongs in the summer. */
const summerOnly: Rule = {
	...rule,
	kind: 'window',
	tag: 'late',
	subject: 'A',
	from: '06-01',
	to: '08-31'
};
const atMost = (subject: string, max: number): Rule => ({
	...rule,
	key: `limit ${subject}`,
	kind: 'limit',
	measure: 'n',
	subject,
	max
});
const keepB = () =>
	t.db.insert(findingChoice).values({
		id: 'choice',
		itemId: itemB,
		ruleKey: rule.key,
		subject: 'A',
		actorType: 'system',
		actorName: 'Home Turf',
		decidedAt: t.ctx().now
	});
async function leaveOutB() {
	use(summerOnly);
	await layOutAll(t.ctx());
}

const thisYear = () => readRun(t.ctx(), p.id, 2027);
const theStep = async () => (await thisYear()).occurrences[0];
const nextExpected = async () => (await thisYear()).occurrences[1].expectedOn;
const states = async () => (await theStep()).lines.map((line) => line.state);
const logged = async () => (await listLog(t.ctx(), { taskId })).map((entry) => entry.action);
const told = () => changes.map((c) => [c.kind, c.lineId]);
const row = async (id: string) =>
	(await t.db.select().from(occurrenceLine).where(eq(occurrenceLine.id, id)))[0];
const conflict = (message: string) => ({ code: 'conflict', message });
const noPlace = conflict(
	'That item is no longer in the program for this area, so it cannot be put back.'
);
const nothingToDo = conflict(
	'Everything left in this step is left out, so there is nothing to mark as done. Keep an item in the program, or skip the step.'
);
/** Every row a layout could write. */
const everyRow = async () => ({
	occurrences: await t.db.select().from(occurrence).orderBy(occurrence.id),
	lines: await t.db.select().from(occurrenceLine).orderBy(occurrenceLine.id),
	tasks: await t.db.select().from(task).orderBy(task.id),
	log: await t.db.select().from(logEntry).orderBy(logEntry.sequence)
});
async function expectNoMoreWrites() {
	const before = await everyRow();
	await layOutAll(t.ctx());
	expect(await everyRow()).toEqual(before);
}

describe('doing lines', () => {
	it('does one line, then the rest, and closes the task on the day of the last', async () => {
		await markDone(t.ctx(), { lineId: aOnA }, { on: '2027-03-10' }, registry);
		expect((await getTask(t.ctx(), taskId)).occurrence).toMatchObject({
			linesDone: 1,
			linesTotal: 3
		});
		await markDone(t.ctx(), { occurrenceId, itemId: itemA }, { on: '2027-03-12' }, registry);
		await markDone(t.ctx(), { lineId: bOnA }, { on: '2027-03-11' }, registry);
		expect(await getTask(t.ctx(), taskId)).toMatchObject({
			status: 'done',
			completedOn: '2027-03-12'
		});
		expect(changes.map((c) => [c.kind, c.subject])).toEqual([
			['done', 'A'],
			['done', 'B'],
			['done', 'A']
		]);
		expect(await theStep()).toMatchObject({ state: 'done', closedOn: '2027-03-12' });
		expect(await listLog(t.ctx(), { taskId })).toMatchObject([
			{ action: 'done', occurredOn: '2027-03-12' }
		]);
		expect(await nextExpected()).toBe('2027-04-09');
	});

	it('does every line when the task is done from This Week, and logs it once', async () => {
		const done = await completeTask(t.ctx(), taskId, { details: { note: 'Windy' } });
		expect(done).toMatchObject({
			status: 'done',
			completedOn: '2027-03-15',
			occurrence: { linesDone: 3, linesTotal: 3 }
		});
		expect(changes).toHaveLength(3);
		expect(await listLog(t.ctx(), { taskId })).toMatchObject([
			{ action: 'done', details: { note: 'Windy' } }
		]);
		// What was said of the whole task is not said of each line.
		expect(changes.map((c) => c.details)).toEqual([{}, {}, {}]);
		expect((await theStep()).lines.map((line) => line.details)).toEqual([{}, {}, {}]);
	});

	it('leaves a left-out line alone when the task is done', async () => {
		await leaveOutB();
		await completeTask(t.ctx(), taskId);
		expect(await states()).toEqual(['done', 'done', 'todo']);
		expect(await getTask(t.ctx(), taskId)).toMatchObject({ status: 'done' });
		expect(told()).toEqual([
			['done', aOnA],
			['done', aOnB]
		]);
		await layOutAll(t.ctx());
		expect(await theStep()).toMatchObject({ state: 'done', lines: [{}, {}, { leftOut: true }] });
	});

	it('closes the step once only left-out lines are still to do', async () => {
		await leaveOutB();
		await markDone(t.ctx(), { lineId: aOnB }, { on: '2027-03-12' }, registry);
		expect((await theStep()).state).toBe('open');
		await markDone(t.ctx(), { lineId: aOnA }, { on: '2027-03-11' }, registry);
		expect(await theStep()).toMatchObject({ state: 'done', closedOn: '2027-03-12' });
		expect(await getTask(t.ctx(), taskId)).toMatchObject({ completedOn: '2027-03-12' });
		expect(await logged()).toEqual(['done']);
	});

	it('closes the step when what was just done leaves the rest out', async () => {
		use(atMost('A', 4));
		await updateItem(t.ctx(), itemB, {
			payload: { label: 'b', subjects: ['A'], adds: [{ measure: 'n', amount: 2 }] }
		});
		expect((await theStep()).lines[2].leftOut).toBe(false);
		// More went down than was planned, which leaves no room for b.
		const plain = testModule().registry.test;
		registry.test.describe = async (ctx, payload, programId, details) => {
			const facts = await plain.describe(ctx, payload, programId);
			const more = details?.more ? 1 : 0;
			const contributions = facts.contributions.map((c) => ({ ...c, amount: c.amount + more }));
			return { ...facts, contributions };
		};
		const input = { on: '2027-03-12', details: { more: true } };
		await markDone(t.ctx(), { occurrenceId, itemId: itemA }, input, registry);
		expect(await theStep()).toMatchObject({
			state: 'done',
			closedOn: '2027-03-12',
			taskId,
			lines: [
				{ state: 'done' },
				{ state: 'done' },
				{ id: bOnA, state: 'todo', leftOut: true, findings: [{ effect: 'left_out' }] }
			]
		});
		expect(await getTask(t.ctx(), taskId)).toMatchObject({
			status: 'done',
			completedOn: '2027-03-12'
		});
		expect(await logged()).toEqual(['done']);
		const before = await thisYear();
		await layOutAll(t.ctx());
		expect(await thisYear()).toEqual(before);
		expect(await nextExpected()).toBe('2027-04-09');
	});

	it('refuses to do a left-out line until it is kept, but skips it', async () => {
		await leaveOutB();
		const refusal = conflict('That is left out. Keep it first.');
		await expect(markDone(t.ctx(), { lineId: bOnA }, {}, registry)).rejects.toMatchObject(refusal);
		await expect(
			markDone(t.ctx(), { occurrenceId, itemId: itemB }, {}, registry)
		).rejects.toMatchObject(refusal);
		expect(changes).toEqual([]);
		await markSkipped(t.ctx(), { lineId: bOnA }, registry);
		expect(await states()).toEqual(['todo', 'todo', 'skipped']);
		expect(await getTask(t.ctx(), taskId)).toMatchObject({ status: 'todo' });
	});

	it('calls the step done if anything was done, and skipped if nothing was', async () => {
		await markDone(t.ctx(), { lineId: bOnA }, { on: '2027-03-10' }, registry);
		await markSkipped(t.ctx(), { occurrenceId, itemId: itemA }, registry);
		expect(await theStep()).toMatchObject({ state: 'done', closedOn: '2027-03-10' });
		expect(await logged()).toEqual(['done']);

		await reopenTask(t.ctx(), taskId);
		expect(await skipTask(t.ctx(), taskId)).toMatchObject({ status: 'skipped', completedOn: null });
		expect(await theStep()).toMatchObject({ state: 'skipped', closedOn: '2027-03-15' });
		expect(changes.slice(-3).map((c) => [c.kind, c.on])).toEqual(
			Array.from({ length: 3 }, () => ['skipped', null])
		);
		expect(await logged()).toEqual(['done', 'reopened', 'skipped']);
	});

	it('keeps the lines in their order when one is skipped', async () => {
		await markSkipped(t.ctx(), { lineId: aOnA }, registry);
		const positions = [aOnA, aOnB, bOnA].map(async (id) => (await row(id)).position);
		expect(await Promise.all(positions)).toEqual([1, 2, 3]);
	});

	it('gives a new line a place of its own beside one that is done', async () => {
		await markDone(t.ctx(), { lineId: bOnA }, {}, registry);
		await updateItem(t.ctx(), itemA, { payload: { label: 'a', subjects: ['A', 'B', 'C'] } });
		const rows = () =>
			t.db.select().from(occurrenceLine).orderBy(occurrenceLine.occurrenceId, occurrenceLine.id);
		const before = await rows();
		const places = before
			.filter((line) => line.occurrenceId === occurrenceId)
			.map((line) => [line.subject, line.state, line.position]);
		expect(places).toHaveLength(4);
		expect(places).toEqual(
			expect.arrayContaining([
				['A', 'todo', 1],
				['B', 'todo', 2],
				['A', 'done', 3],
				['C', 'todo', 4]
			])
		);
		await layOutAll(t.ctx());
		expect(await rows()).toEqual(before);
	});

	it('refuses a day that has not come', async () => {
		const refusal = {
			code: 'invalid',
			fields: { on: "A task can't be done on a day that hasn't come." }
		};
		const late = { on: '2027-03-16' };
		await expect(markDone(t.ctx(), { lineId: aOnA }, late, registry)).rejects.toMatchObject(
			refusal
		);
		await expect(completeTask(t.ctx(), taskId, late)).rejects.toMatchObject(refusal);
		await markDone(t.ctx(), { lineId: aOnA }, {}, registry);
		await expect(correctLine(t.ctx(), aOnA, late, registry)).rejects.toMatchObject(refusal);
	});

	it('refuses what changes nothing, and what is not there', async () => {
		await markDone(t.ctx(), { lineId: aOnA }, {}, registry);
		await expect(markDone(t.ctx(), { lineId: aOnA }, {}, registry)).rejects.toMatchObject(
			conflict('That is already done.')
		);
		await expect(markSkipped(t.ctx(), { lineId: aOnA }, registry)).rejects.toMatchObject(
			conflict('That is already done.')
		);
		await expect(putBack(t.ctx(), { lineId: aOnB }, registry)).rejects.toMatchObject(
			conflict('That is still to do.')
		);
		await expect(correctLine(t.ctx(), aOnB, { on: '2027-03-01' }, registry)).rejects.toMatchObject({
			code: 'conflict'
		});
		await expect(correctLine(t.ctx(), aOnA, {}, registry)).rejects.toMatchObject({
			code: 'invalid'
		});
		for (const target of [
			{ lineId: 'nope' },
			{ lineId: '\0' },
			{ occurrenceId: 'nope', itemId: itemA },
			{ occurrenceId, itemId: 'nope' }
		]) {
			await expect(markDone(t.ctx(), target, {}, registry)).rejects.toMatchObject({
				code: 'not_found'
			});
		}
		expect(changes).toHaveLength(1);
	});

	it('refuses to close a task twice, and tells the module nothing', async () => {
		await completeTask(t.ctx(), taskId);
		changes.length = 0;
		const done = conflict('That task is already done.');
		await expect(completeTask(t.ctx(), taskId)).rejects.toMatchObject(done);
		await expect(skipTask(t.ctx(), taskId)).rejects.toMatchObject(done);
		await reopenTask(t.ctx(), taskId);
		await skipTask(t.ctx(), taskId);
		changes.length = 0;
		await expect(completeTask(t.ctx(), taskId)).rejects.toMatchObject(
			conflict('That task is already skipped.')
		);
		expect(changes).toEqual([]);
		expect(await logged()).toEqual(['done', 'reopened', 'skipped']);
	});
});

describe('putting back', () => {
	it('puts one line back and reopens the task', async () => {
		await markDone(t.ctx(), { lineId: aOnA }, { details: { pounds: 4 } }, registry);
		await completeTask(t.ctx(), taskId);
		await putBack(t.ctx(), { lineId: aOnA }, registry);
		expect(await getTask(t.ctx(), taskId)).toMatchObject({ status: 'todo', completedOn: null });
		expect(await theStep()).toMatchObject({
			state: 'open',
			closedOn: null,
			lines: [{ state: 'todo', doneOn: null, details: { pounds: 4 } }, {}, {}]
		});
		expect(await logged()).toEqual(['done', 'reopened']);
		expect(changes.at(-1)).toMatchObject({ kind: 'reopened', lineId: aOnA, on: null });

		// Done again, it starts from what was recorded.
		await markDone(t.ctx(), { lineId: aOnA }, {}, registry);
		expect(changes.at(-1)).toMatchObject({ kind: 'done', details: { pounds: 4 } });
	});

	it('puts every line back when the task is put back', async () => {
		await markSkipped(t.ctx(), { lineId: aOnA }, registry);
		await completeTask(t.ctx(), taskId);
		changes.length = 0;
		// Its dates changed while it was closed, so it comes back on the new ones.
		await t.db
			.update(programStep)
			.set({ trigger: on('03-20') })
			.where(eq(programStep.id, stepId));
		expect(await reopenTask(t.ctx(), taskId)).toMatchObject({
			status: 'todo',
			completedOn: null,
			dueStart: '2027-03-20',
			dueEnd: '2027-04-02',
			occurrence: { linesDone: 0, linesTotal: 3 }
		});
		expect(await states()).toEqual(['todo', 'todo', 'todo']);
		expect(told()).toEqual([
			['reopened', aOnA],
			['reopened', aOnB],
			['reopened', bOnA]
		]);
		expect(await logged()).toEqual(['done', 'reopened']);
		await expect(reopenTask(t.ctx(), taskId)).rejects.toMatchObject(
			conflict('That task is still to do.')
		);
	});

	it('refuses to put back a step that is no longer called for', async () => {
		await storeRain(
			t.ctx(),
			Array.from({ length: 21 }, (_, i) => ({
				date: new Date(Date.UTC(2027, 1, 22 + i)).toISOString().slice(0, 10),
				totalMm: 0
			}))
		);
		const step = await addStep(t.ctx(), p.id, {
			trigger: {
				kind: 'whenever',
				measure: 'rain',
				lookbackDays: 21,
				aggregate: 'sum',
				below: 2.5,
				windowDays: 5,
				restDays: 7
			}
		});
		await newItem(step.id, 'water', ['B']);
		const raised = (await thisYear()).occurrences.find((o) => o.stepId === step.id)!;
		await completeTask(t.ctx(), raised.taskId!);
		await storeRain(t.ctx(), [{ date: '2027-03-14', totalMm: 10 }]);
		await expect(reopenTask(t.ctx(), raised.taskId!)).rejects.toMatchObject(
			conflict('That step is no longer called for.')
		);
		expect(await getTask(t.ctx(), raised.taskId!)).toMatchObject({ status: 'done' });
	});

	it('refuses to put back a line whose item no longer goes there', async () => {
		await completeTask(t.ctx(), taskId);
		await updateItem(t.ctx(), itemA, { payload: { label: 'a', subjects: ['A'] } });
		const before = await theStep();
		await expect(putBack(t.ctx(), { lineId: aOnB }, registry)).rejects.toMatchObject(noPlace);
		await expect(putBack(t.ctx(), { occurrenceId, itemId: itemA }, registry)).rejects.toMatchObject(
			noPlace
		);
		await expect(reopenTask(t.ctx(), taskId)).rejects.toMatchObject(noPlace);
		expect(await theStep()).toEqual(before);
		expect(before).toMatchObject({ state: 'done', lines: [{}, { id: aOnB, state: 'done' }, {}] });
		expect(await logged()).toEqual(['done']);

		// The others still have theirs.
		await putBack(t.ctx(), { lineId: aOnA }, registry);
		expect(await states()).toEqual(['todo', 'done', 'done']);
	});

	it('refuses to put back a line whose item has been deleted', async () => {
		await completeTask(t.ctx(), taskId);
		await deleteItem(t.ctx(), itemB);
		await expect(putBack(t.ctx(), { lineId: bOnA }, registry)).rejects.toMatchObject(noPlace);
		expect(await states()).toEqual(['done', 'done', 'done']);
		// The step after counts from this one, so it has to go first.
		await deleteStep(t.ctx(), (await thisYear()).occurrences[1].stepId);
		await deleteStep(t.ctx(), stepId);
		await expect(reopenTask(t.ctx(), taskId)).rejects.toMatchObject(noPlace);
		expect(await logged()).toEqual(['done']);
	});

	it('opens the step again for a skipped line that was left out and has since been kept', async () => {
		await leaveOutB();
		await skipTask(t.ctx(), taskId);
		await keepB();
		await putBack(t.ctx(), { lineId: bOnA }, registry);
		expect(await theStep()).toMatchObject({ state: 'open', lines: [{}, {}, { leftOut: false }] });
		expect(await states()).toEqual(['skipped', 'skipped', 'todo']);
		expect(await getTask(t.ctx(), taskId)).toMatchObject({ status: 'todo' });
		expect(await logged()).toEqual(['skipped', 'reopened']);
	});

	it('opens the step again for a line that "done" passed over and has since been kept', async () => {
		await leaveOutB();
		await completeTask(t.ctx(), taskId);
		await keepB();
		changes.length = 0;
		await putBack(t.ctx(), { lineId: bOnA }, registry);
		expect(await states()).toEqual(['done', 'done', 'todo']);
		expect(await getTask(t.ctx(), taskId)).toMatchObject({ status: 'todo' });
		// The line itself was to do all along.
		expect(changes).toEqual([]);
		expect(await logged()).toEqual(['done', 'reopened']);
	});

	it('puts back a line that is still left out, and opens the step without a task', async () => {
		await leaveOutB();
		await skipTask(t.ctx(), taskId);
		await putBack(t.ctx(), { lineId: bOnA }, registry);
		const now = await theStep();
		expect(now).toMatchObject({ state: 'open', closedOn: null, taskId: null });
		expect(now.lines).toMatchObject([
			{ state: 'skipped' },
			{ state: 'skipped' },
			{ id: bOnA, state: 'todo', leftOut: true, findings: [{ ruleKey: rule.key }] }
		]);
		await expectNoMoreWrites();

		await keepB();
		await layOutAll(t.ctx());
		const back = await theStep();
		expect(await getTask(t.ctx(), back.taskId!)).toMatchObject({ status: 'todo', pinned: false });
	});

	it('puts back a left-out line beside one that is done, which keeps its day', async () => {
		await leaveOutB();
		await completeTask(t.ctx(), taskId, { on: '2027-03-10' });
		await putBack(t.ctx(), { lineId: bOnA }, registry);
		expect(await theStep()).toMatchObject({
			state: 'open',
			taskId: null,
			lines: [{ state: 'done', doneOn: '2027-03-10' }, { state: 'done' }, { leftOut: true }]
		});
		expect(await nextExpected()).toBe('2027-04-07');
	});

	it('keeps the task with a left-out line that is put back when it was put there by hand', async () => {
		const window = { dueStart: '2027-04-01', dueEnd: '2027-04-03' };
		await rescheduleTask(t.ctx(), taskId, window);
		await leaveOutB();
		await skipTask(t.ctx(), taskId);
		await putBack(t.ctx(), { lineId: bOnA }, registry);
		expect(await theStep()).toMatchObject({ state: 'open', taskId, ...window });
		expect(await getTask(t.ctx(), taskId)).toMatchObject({ ...window, status: 'todo' });
		await expectNoMoreWrites();
	});

	it('keeps the note of a task that goes as its left-out line is put back', async () => {
		await updateTask(t.ctx(), taskId, { notes: 'Gate code 12' });
		await leaveOutB();
		await skipTask(t.ctx(), taskId);
		await putBack(t.ctx(), { lineId: bOnA }, registry);
		expect(await theStep()).toMatchObject({ state: 'open', taskId: null });
		await expectNoMoreWrites();
		await keep(t.ctx(), p.id, { itemId: itemB, ruleKey: rule.key, subject: 'A' });
		expect(await getTask(t.ctx(), (await theStep()).taskId!)).toMatchObject({
			status: 'todo',
			notes: 'Gate code 12',
			pinned: false
		});
	});

	it('puts a task back where it was when everything in it is left out', async () => {
		await updateTask(t.ctx(), taskId, { notes: 'Gate code 12' });
		const { dueStart, dueEnd } = await getTask(t.ctx(), taskId);
		await completeTask(t.ctx(), taskId);
		use(summerOnly, atMost('A', 0), atMost('B', 0));
		// Its day has changed since, but it is kept where it was.
		await t.db
			.update(programStep)
			.set({ trigger: on('03-20') })
			.where(eq(programStep.id, stepId));
		expect(await reopenTask(t.ctx(), taskId)).toMatchObject({
			id: taskId,
			status: 'todo',
			completedOn: null,
			notes: 'Gate code 12',
			dueStart,
			dueEnd,
			pinned: true,
			occurrence: { linesDone: 0, linesTotal: 0 }
		});
		expect(await theStep()).toMatchObject({
			state: 'open',
			taskId,
			expectedOn: dueStart,
			basis: { byHand: true },
			lines: Array.from({ length: 3 }, () => ({ state: 'todo', leftOut: true }))
		});
		expect(await logged()).toEqual(['done', 'reopened']);
		await expectNoMoreWrites();
	});

	it('puts back what lapsed with its year, and keeps it to be decided on', async () => {
		const newYear = t.ctx(undefined, new Date('2028-01-05T16:00:00Z'));
		use(summerOnly, atMost('A', 0), atMost('B', 0));
		await layOutAll(t.ctx());
		await layOutAll(newYear);
		expect(await theStep()).toMatchObject({ state: 'skipped', taskId: null });
		await putBack(newYear, { lineId: aOnA }, registry);
		const back = await theStep();
		expect(back).toMatchObject({
			state: 'open',
			lines: [{ state: 'todo', leftOut: true }, {}, {}]
		});
		expect(await getTask(newYear, back.taskId!)).toMatchObject({
			status: 'todo',
			pinned: true,
			dueStart: '2027-03-14'
		});
		const before = await everyRow();
		await layOutAll(newYear);
		expect(await everyRow()).toEqual(before);
	});
});

describe('correcting', () => {
	it('corrects a done line without touching the log, and moves the steps that count from it', async () => {
		await completeTask(t.ctx(), taskId, { on: '2027-02-20' });
		expect(await nextExpected()).toBe('2027-03-20');
		const log = await listLog(t.ctx());
		await correctLine(t.ctx(), aOnA, { on: '2027-03-01' }, registry);
		expect(changes.at(-1)).toMatchObject({ kind: 'corrected', lineId: aOnA, on: '2027-03-01' });
		expect(await listLog(t.ctx())).toEqual(log);
		expect(await theStep()).toMatchObject({ state: 'done', closedOn: '2027-03-01' });
		expect(await getTask(t.ctx(), taskId)).toMatchObject({
			status: 'done',
			completedOn: '2027-03-01'
		});
		expect(await nextExpected()).toBe('2027-03-29');
	});

	it('does nothing when the correction is what is there already', async () => {
		await markDone(t.ctx(), { lineId: aOnA }, { details: { pounds: 4 } }, registry);
		changes.length = 0;
		const described = vi.spyOn(registry.test, 'describe');
		const same = { on: '2027-03-15', details: { pounds: 4 } };
		await correctLine(t.ctx(), aOnA, same, registry);
		await correctLine(t.ctx(), aOnA, { on: same.on }, registry);
		// Neither the line nor its run was worked out again.
		expect(described).not.toHaveBeenCalled();
		expect(changes).toEqual([]);
	});

	it('fixes what a line counts for on the day it is done', async () => {
		// As a module does whose figures rest on what was recorded.
		const limit: Rule = { ...rule, kind: 'limit', measure: 'n', subject: 'A', max: 10 };
		use(limit);
		const { registry: plain } = testModule();
		registry.test.describe = async (ctx, payload, programId, details) => {
			const facts = await plain.test.describe(ctx, payload, programId);
			const amount = details?.pounds;
			if (typeof amount !== 'number') return facts;
			return { ...facts, contributions: facts.contributions.map((c) => ({ ...c, amount })) };
		};
		const applied = async () => (await thisYear()).totals[0].applied;

		await markDone(t.ctx(), { lineId: aOnA }, { details: { pounds: 3 } }, registry);
		expect((await row(aOnA)).facts).toMatchObject({
			label: 'a',
			contributions: [{ subject: 'A', amount: 3 }, { subject: 'B' }]
		});
		await updateItem(t.ctx(), itemA, {
			payload: { label: 'a', subjects: ['A', 'B'], adds: [{ measure: 'n', amount: 9 }] }
		});
		expect(await applied()).toBe(3);

		await correctLine(t.ctx(), aOnA, { details: { pounds: 4 } }, registry);
		expect(await row(aOnA)).toMatchObject({
			doneOn: '2027-03-15',
			details: { pounds: 4 },
			facts: { contributions: [{ amount: 4 }, {}] }
		});
		expect(await applied()).toBe(4);

		await putBack(t.ctx(), { lineId: aOnA }, registry);
		expect(await row(aOnA)).toMatchObject({ doneOn: null, details: { pounds: 4 }, facts: null });
		expect(await applied()).toBe(0);
	});
});

describe("a step's task", () => {
	it('refuses to be retitled, moved or deleted, and lets its notes change', async () => {
		const refusal = conflict('This comes from a program. Change it there.');
		await expect(updateTask(t.ctx(), taskId, { title: 'Mine' })).rejects.toMatchObject(refusal);
		await expect(updateTask(t.ctx(), taskId, { areaId: 'other' })).rejects.toMatchObject(refusal);
		await expect(deleteTask(t.ctx(), taskId)).rejects.toMatchObject(
			conflict('This comes from a program. Skip it, or change the program.')
		);
		// The task form sends the title and area along with the notes.
		const { title, areaId } = await getTask(t.ctx(), taskId);
		const changed = await updateTask(t.ctx(), taskId, { title, areaId, notes: 'Gate code 12' });
		expect(changed).toMatchObject({ title, notes: 'Gate code 12' });
	});

	it('leaves other tasks as they were', async () => {
		const own = await createTask(t.ctx(), {
			title: 'Mow',
			dueStart: '2027-03-15',
			dueEnd: '2027-03-15'
		});
		await completeTask(t.ctx(), own.id);
		await reopenTask(t.ctx(), own.id);
		await deleteTask(t.ctx(), own.id);
		expect(changes).toEqual([]);
	});

	it('counts the later steps from where a task was moved by hand', async () => {
		expect(await nextExpected()).toBe('2027-04-12');
		const window = { dueStart: '2027-04-01', dueEnd: '2027-04-03' };
		expect(await rescheduleTask(t.ctx(), taskId, window)).toMatchObject({
			...window,
			pinned: true,
			occurrence: { id: occurrenceId }
		});
		expect(await nextExpected()).toBe('2027-04-29');
	});

	describe('moved to where nothing in it is due', () => {
		const window = { dueStart: '2027-09-01', dueEnd: '2027-09-03' };
		let own: string;
		let feed: string;

		/** A feeding on May 1, with a note on its task, moved past the last day nitrogen may go down. */
		beforeEach(async () => {
			use({
				...rule,
				kind: 'window',
				tag: 'nitrogen',
				subject: 'A',
				from: '05-01',
				to: '08-15'
			});
			const step = await addStep(t.ctx(), p.id, { trigger: on('05-01') });
			feed = (await newItem(step.id, 'feed', ['A'], 0, ['nitrogen'])).id;
			const next = await addStep(t.ctx(), p.id, {
				trigger: { kind: 'after', stepId: step.id, minDays: 28, maxDays: 42 }
			});
			await newItem(next.id, 'lime', ['A']);
			own = (await moved()).taskId!;
			await updateTask(t.ctx(), own, { notes: 'Gate code 12' });
		});
		const moved = async () => (await thisYear()).occurrences[2];

		it('stays there, with its note and what was left out', async () => {
			expect(await rescheduleTask(t.ctx(), own, window)).toMatchObject({
				id: own,
				...window,
				status: 'todo',
				pinned: true,
				notes: 'Gate code 12',
				occurrence: { linesDone: 0, linesTotal: 0 }
			});
			expect(await moved()).toMatchObject({
				state: 'open',
				taskId: own,
				...window,
				lines: [
					{
						state: 'todo',
						leftOut: true,
						findings: [{ ruleKey: rule.key, figures: { on: '2027-09-01', to: '2027-08-15' } }]
					}
				]
			});
			await expectNoMoreWrites();
			// The step after counts from where it was put, and does not wait for it.
			const november = t.ctx(undefined, new Date('2027-11-20T16:00:00Z'));
			await layOutAll(november);
			expect((await thisYear()).occurrences[3].expectedOn).toBe('2027-09-29');
			expect(await getTask(november, own)).toMatchObject({ ...window, pinned: true });
		});

		it('is due there once its item is kept', async () => {
			await rescheduleTask(t.ctx(), own, window);
			await keep(t.ctx(), p.id, { itemId: feed, ruleKey: rule.key, subject: 'A' });
			expect(await moved()).toMatchObject({
				taskId: own,
				...window,
				lines: [{ leftOut: false, findings: [{ kept: true }] }]
			});
			expect(await completeTask(t.ctx(), own)).toMatchObject({ status: 'done' });
		});

		it('cannot be done, and says what to do instead', async () => {
			await rescheduleTask(t.ctx(), own, window);
			const before = await everyRow();
			await expect(completeTask(t.ctx(), own)).rejects.toMatchObject(nothingToDo);
			expect(await everyRow()).toEqual(before);
			expect(changes).toEqual([]);
		});

		it('can be skipped', async () => {
			await rescheduleTask(t.ctx(), own, window);
			expect(await skipTask(t.ctx(), own)).toMatchObject({ id: own, status: 'skipped' });
			expect(await moved()).toMatchObject({ state: 'skipped', lines: [{ state: 'skipped' }] });
		});

		it('stays open until the last left-out line in it is dealt with', async () => {
			await newItem((await moved()).stepId, 'more', ['A'], 0, ['nitrogen']);
			await rescheduleTask(t.ctx(), own, window);
			const [first, second] = (await moved()).lines;
			await markSkipped(t.ctx(), { lineId: first.id }, registry);
			expect(await moved()).toMatchObject({
				state: 'open',
				taskId: own,
				lines: [{ state: 'skipped' }, { state: 'todo', leftOut: true }]
			});
			expect(await getTask(t.ctx(), own)).toMatchObject({ ...window, status: 'todo' });
			await expectNoMoreWrites();
			await markSkipped(t.ctx(), { lineId: second.id }, registry);
			expect(await moved()).toMatchObject({ state: 'skipped' });
			expect(await getTask(t.ctx(), own)).toMatchObject({ status: 'skipped' });
		});

		it('can be skipped once it has no items left at all', async () => {
			await rescheduleTask(t.ctx(), own, window);
			await deleteItem(t.ctx(), feed);
			await expect(completeTask(t.ctx(), own)).rejects.toMatchObject(
				conflict('This step has no items, so there is nothing to mark as done. You can skip it.')
			);
			expect(await skipTask(t.ctx(), own)).toMatchObject({ id: own, status: 'skipped' });
			expect(await moved()).toMatchObject({ state: 'skipped', lines: [] });
		});
	});

	it('cannot be done when what is left of it is left out, and keeps what was done', async () => {
		await leaveOutB();
		await markDone(t.ctx(), { lineId: aOnA }, {}, registry);
		use(summerOnly, atMost('B', 0));
		await rescheduleTask(t.ctx(), taskId, { dueStart: '2027-04-01', dueEnd: '2027-04-03' });
		const before = await everyRow();
		expect(await theStep()).toMatchObject({
			state: 'open',
			taskId,
			lines: [{ state: 'done' }, { leftOut: true }, { leftOut: true }]
		});
		await expect(completeTask(t.ctx(), taskId)).rejects.toMatchObject(nothingToDo);
		expect(await everyRow()).toEqual(before);
	});

	it('stays open by hand as its due lines are done one by one, and closes when it is done whole', async () => {
		const window = { dueStart: '2027-04-01', dueEnd: '2027-04-03' };
		await leaveOutB();
		await rescheduleTask(t.ctx(), taskId, window);
		await markDone(t.ctx(), { occurrenceId, itemId: itemA }, { on: '2027-03-10' }, registry);
		await correctLine(t.ctx(), aOnA, { on: '2027-03-12' }, registry);
		expect(await theStep()).toMatchObject({ state: 'open', taskId });
		expect(await getTask(t.ctx(), taskId)).toMatchObject({ status: 'todo' });

		// Doing the whole task passes over what is left out, as for any other.
		await putBack(t.ctx(), { lineId: aOnA }, registry);
		await completeTask(t.ctx(), taskId);
		expect(await theStep()).toMatchObject({ state: 'done', closedOn: '2027-03-15' });
		await correctLine(t.ctx(), aOnA, { on: '2027-03-14' }, registry);
		expect(await getTask(t.ctx(), taskId)).toMatchObject({
			status: 'done',
			completedOn: '2027-03-14'
		});
	});

	it('stays where it was put by hand when it is done and put back', async () => {
		const window = { dueStart: '2027-04-01', dueEnd: '2027-04-03' };
		await rescheduleTask(t.ctx(), taskId, window);
		await completeTask(t.ctx(), taskId);
		expect(await reopenTask(t.ctx(), taskId)).toMatchObject({ ...window, pinned: true });
	});
});

describe('what goes wrong', () => {
	it('rolls everything back when the module fails', async () => {
		const failing = testModule({ failOn: 'done' });
		const message = 'The test module fails on "done".';
		await expect(markDone(t.ctx(), { lineId: aOnA }, {}, failing.registry)).rejects.toThrow(
			message
		);
		expect(
			(await readRun(t.ctx(), p.id, 2027, failing.registry)).occurrences[0].lines[0].state
		).toBe('todo');

		modules.test = failing.registry.test;
		await expect(completeTask(t.ctx(), taskId)).rejects.toThrow(message);
		expect(await states()).toEqual(['todo', 'todo', 'todo']);
		expect(await getTask(t.ctx(), taskId)).toMatchObject({ status: 'todo' });
		expect(await logged()).toEqual([]);
	});

	it('takes back the lines before the one the module fails on', async () => {
		const plain = modules.test;
		let calls = 0;
		modules.test = {
			...plain,
			onLine: (ctx, change) =>
				++calls === 3 ? Promise.reject(new Error('No room.')) : plain.onLine(ctx, change)
		};
		await expect(completeTask(t.ctx(), taskId)).rejects.toThrow('No room.');
		expect(calls).toBe(3);
		expect(await states()).toEqual(['todo', 'todo', 'todo']);
		expect(await row(aOnA)).toMatchObject({ doneOn: null, facts: null });
		expect(await getTask(t.ctx(), taskId)).toMatchObject({ status: 'todo' });
		expect(await logged()).toEqual([]);
	});

	it('leaves the step closed when the module fails on a line put back', async () => {
		await completeTask(t.ctx(), taskId);
		const before = await theStep();
		const failing = testModule({ failOn: 'reopened' });
		const message = 'The test module fails on "reopened".';
		await expect(putBack(t.ctx(), { lineId: aOnA }, failing.registry)).rejects.toThrow(message);
		modules.test = failing.registry.test;
		await expect(reopenTask(t.ctx(), taskId)).rejects.toThrow(message);
		expect(await theStep()).toEqual(before);
		expect(await getTask(t.ctx(), taskId)).toMatchObject({ status: 'done' });
		expect(await logged()).toEqual(['done']);
	});

	it('takes back the task and its log entry when the layout after them fails', async () => {
		const plain = modules.test;
		let seen: unknown[] = [];
		modules.test = {
			...plain,
			rules: async (ctx) => {
				seen = (await listLog(ctx, { taskId })).map((entry) => entry.action);
				throw new Error('No rules today.');
			}
		};
		await expect(completeTask(t.ctx(), taskId)).rejects.toThrow('No rules today.');
		modules.test = plain;
		// It had been written by then.
		expect(seen).toEqual(['done']);
		expect(await states()).toEqual(['todo', 'todo', 'todo']);
		expect(await getTask(t.ctx(), taskId)).toMatchObject({ status: 'todo', completedOn: null });
		expect(await logged()).toEqual([]);
	});

	it('lets only one of two at once through', async () => {
		const results = await Promise.allSettled([
			completeTask(t.ctx(), taskId),
			markDone(t.ctx(), { lineId: aOnA }, {}, registry)
		]);
		expect(changes.filter((c) => c.lineId === aOnA)).toHaveLength(1);
		const refused = results.filter((r) => r.status === 'rejected');
		expect(refused.length).toBeLessThanOrEqual(1);
		for (const { reason } of refused) expect(reason).toMatchObject({ code: 'conflict' });
		expect(await states()).toEqual(['done', 'done', 'done']);
		expect(await logged()).toEqual(['done']);
	});

	it('lets the same task be done only once by two at once', async () => {
		const results = await Promise.allSettled([
			completeTask(t.ctx(), taskId),
			completeTask(t.ctx(), taskId)
		]);
		expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
		expect(changes).toHaveLength(3);
		expect(await logged()).toEqual(['done']);
	});

	it('takes changes to two steps of a program at once', async () => {
		const second = (await thisYear()).occurrences[1];
		await Promise.all([
			markDone(t.ctx(), { occurrenceId, itemId: itemA }, { on: '2027-03-10' }, registry),
			markDone(t.ctx(), { lineId: second.lines[0].id }, { on: '2027-03-12' }, registry),
			markSkipped(t.ctx(), { lineId: bOnA }, registry),
			rescheduleTask(t.ctx(), (await readRun(t.ctx(), p.id, 2028)).occurrences[0].taskId!, {
				dueStart: '2028-05-01',
				dueEnd: '2028-05-02'
			})
		]);
		const run = await thisYear();
		expect(run.occurrences).toMatchObject([
			{ state: 'done', closedOn: '2027-03-10' },
			{ state: 'done', closedOn: '2027-03-12' }
		]);
		for (const { taskId: id, closedOn } of run.occurrences) {
			expect(await getTask(t.ctx(), id!)).toMatchObject({ status: 'done', completedOn: closedOn });
		}
		expect((await readRun(t.ctx(), p.id, 2028)).occurrences[1].expectedOn).toBe('2028-05-29');
		// Nothing was left for a later layout to put right.
		await layOutAll(t.ctx());
		expect(await thisYear()).toEqual(run);
	});
});

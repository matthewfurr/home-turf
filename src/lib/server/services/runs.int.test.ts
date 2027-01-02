import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays } from '../../dates';
import type { Rule, Trigger } from '../../engine/types';
import {
	area,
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
import { modules } from '../engine/modules';
import { setupTestDb } from '../testing/db';
import { testModule } from '../testing/engine-module';
import { archiveArea, createArea } from './areas';
import { keep, takeBack } from './choices';
import { ensureYardEvents, listEvents, updateEvent } from './events';
import { occurrenceOfTask } from './occurrence-read';
import {
	addItem,
	addStep,
	createProgram,
	deleteItem,
	deleteStep,
	updateItem,
	updateStep
} from './programs';
import { markDone } from './lines';
import { listLog } from './log';
import { storeRain } from './rain';
import { runsInOrder } from './run-order';
import { layOutAll, layOutProgram, layOutRun, readRun, type RunView } from './runs';
import { completeTask, getTask, listTasks, rescheduleTask, updateTask } from './tasks';
import { weekView } from './week';
import { saveYard } from './yard';

const home = {
	name: 'Home',
	placeName: 'Columbia, South Carolina',
	latitude: 34.0,
	longitude: -81.03,
	timeZone: 'America/New_York',
	hardinessZone: '8b',
	lastSpringFrost: '03-20',
	firstFallFrost: '11-10'
};

let t: Awaited<ReturnType<typeof setupTestDb>>;
let areaA: string;
let areaB: string;

beforeAll(async () => {
	t = await setupTestDb();
	await saveYard(t.ctx(), home);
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
	await t.db.delete(area);
	await t.db.delete(rainReading);
	await t.db.delete(event);
	await ensureYardEvents(t.ctx(), 2027);
	await ensureYardEvents(t.ctx(), 2028);
	areaA = (await createArea(t.ctx(), { name: 'A', kind: 'lawn' })).id;
	areaB = (await createArea(t.ctx(), { name: 'B', kind: 'lawn' })).id;
	use();
});
afterAll(async () => {
	delete modules.test;
	await t?.drop();
});

/** Registers the test module, since an event or a task has no registry to pass on. */
function use(...rules: Rule[]) {
	modules.test = testModule({ rules }).registry.test;
}

const on = (day: string, windowDays = 14): Trigger => ({ kind: 'date', on: day, windowDays });
const dry: Trigger = {
	kind: 'whenever',
	measure: 'rain',
	lookbackDays: 21,
	aggregate: 'sum',
	below: 2.5,
	windowDays: 5,
	restDays: 7
};
const rule = { key: 'r', reason: 'Too much.', sourceUrl: 'https://example.com/rule' };
const limit = (max: number): Rule => ({
	...rule,
	kind: 'limit',
	measure: 'n',
	subject: areaA,
	max
});

/** A program, made `minutes` after the test's now: the older of two is placed first. */
const newProgram = (name = 'Lawn', minutes = 0) =>
	createProgram(t.ctx(undefined, new Date(t.ctx().now.getTime() + minutes * 60_000)), {
		module: 'test',
		name
	});

const newItem = (stepId: string, label: string, subjects: string[], n = 0) =>
	addItem(t.ctx(), stepId, {
		payload: { label, subjects, adds: n ? [{ measure: 'n', amount: n }] : [] }
	});

/** A program with one step that holds one item. */
async function oneStep({
	trigger = on('04-01'),
	subjects = [areaA],
	n = 0,
	minutes = 0
}: { trigger?: Trigger; subjects?: string[]; n?: number; minutes?: number } = {}) {
	const p = await newProgram('Lawn', minutes);
	const step = await addStep(t.ctx(), p.id, { trigger });
	const item = await newItem(step.id, 'Feed', subjects, n);
	return { p, step, item };
}

/** Marks lines done straight in the table: marking them properly is another service's work. */
async function setDone(lineId: string, doneOn: string) {
	await t.db
		.update(occurrenceLine)
		.set({ state: 'done', doneOn })
		.where(eq(occurrenceLine.id, lineId));
}

async function everything() {
	return {
		occurrences: await t.db.select().from(occurrence).orderBy(occurrence.id),
		lines: await t.db.select().from(occurrenceLine).orderBy(occurrenceLine.id),
		tasks: await t.db.select().from(task).orderBy(task.id)
	};
}

/** Stores a day without rain for each of the 21 before a day. */
const noRain = (until = '2027-03-15') =>
	storeRain(
		t.ctx(),
		Array.from({ length: 21 }, (_, i) => ({ date: addDays(until, i - 21), totalMm: 0 }))
	);
const rained = () => storeRain(t.ctx(), [{ date: '2027-03-14', totalMm: 10 }]);

const setSkipped = (lineId: string) =>
	t.db.update(occurrenceLine).set({ state: 'skipped' }).where(eq(occurrenceLine.id, lineId));

/** Waits until something in this database waits for a lock. */
const blocked = () =>
	vi.waitFor(async () => {
		const rows = await t.db.execute(
			sql`select 1 from pg_stat_activity
				where datname = current_database() and wait_event_type = 'Lock'`
		);
		expect(rows.length).toBeGreaterThan(0);
	});

const frostStep = (series: string): Trigger => ({
	kind: 'event',
	series,
	edge: 'start',
	offsetDays: 0,
	beforeDays: 0,
	afterDays: 6
});

const linesOf = (run: RunView) => run.occurrences.flatMap((o) => o.lines);

describe("a step's task", () => {
	it('is one, with the title and source the module gives', async () => {
		const { p, step } = await oneStep();
		await layOutProgram(t.ctx(), p.id);
		const tasks = await listTasks(t.ctx(), {});
		expect(tasks).toHaveLength(2); // This year's and next year's.
		expect(tasks[0]).toMatchObject({
			title: 'Test: Step 1',
			notes: '',
			status: 'todo',
			origin: 'rule',
			sourceUrl: 'https://example.com/source',
			anchor: null,
			pinned: false,
			dueStart: '2027-04-01',
			dueEnd: '2027-04-14',
			areaId: areaA,
			occurrence: {
				programId: p.id,
				season: 2027,
				stepId: step.id,
				linesDone: 0,
				linesTotal: 1,
				href: expect.stringContaining('/test/') as string
			}
		});
		expect(await getTask(t.ctx(), tasks[0].id)).toEqual(tasks[0]);
		expect(await occurrenceOfTask(t.ctx(), tasks[0].id)).toMatchObject({
			id: tasks[0].occurrence!.id,
			programId: p.id,
			season: 2027
		});
		const later = t.ctx(undefined, new Date('2027-04-02T16:00:00Z'));
		expect((await weekView(later)).dueNow).toEqual([tasks[0]]);
	});

	it('has no area when the step covers two', async () => {
		await oneStep({ subjects: [areaA, areaB] });
		const [first] = await listTasks(t.ctx(), {});
		expect(first).toMatchObject({ areaId: null, occurrence: { linesDone: 0, linesTotal: 2 } });
	});

	it('takes the new title when the step is renamed', async () => {
		const { step } = await oneStep();
		await updateStep(t.ctx(), step.id, { title: 'Round 1' });
		expect((await listTasks(t.ctx(), {})).map((found) => found.title)).toEqual([
			'Test: Round 1',
			'Test: Round 1'
		]);
	});

	it('is not made while every line is left out, and is once one is kept', async () => {
		use({ ...rule, kind: 'window', tag: 'n', subject: areaA, from: '05-01', to: '08-15' });
		const p = await newProgram();
		const step = await addStep(t.ctx(), p.id, { trigger: on('04-01') });
		const item = await addItem(t.ctx(), step.id, {
			payload: { label: 'Feed', subjects: [areaA], tags: ['n'] }
		});
		expect(await listTasks(t.ctx(), {})).toEqual([]);
		// There is still something to do, if only someone says to keep it.
		expect((await readRun(t.ctx(), p.id, 2027)).occurrences).toMatchObject([{ state: 'open' }]);
		expect(linesOf(await readRun(t.ctx(), p.id, 2027))).toMatchObject([
			{ leftOut: true, findings: [{ ruleKey: 'r', effect: 'left_out', kept: false }] }
		]);

		await t.db.insert(findingChoice).values({
			id: 'choice',
			itemId: item.id,
			ruleKey: 'r',
			subject: areaA,
			actorType: 'system',
			actorName: 'Home Turf',
			decidedAt: t.ctx().now
		});
		await layOutProgram(t.ctx(), p.id);
		expect(await listTasks(t.ctx(), {})).toHaveLength(2);
		expect(linesOf(await readRun(t.ctx(), p.id, 2027))).toMatchObject([
			{ leftOut: false, findings: [{ kept: true }] }
		]);

		await t.db.delete(findingChoice);
		await layOutProgram(t.ctx(), p.id);
		expect(await listTasks(t.ctx(), {})).toEqual([]);
	});

	it('moves with its event, and not once it was moved by hand', async () => {
		const trigger: Trigger = {
			kind: 'event',
			series: 'last_spring_frost',
			edge: 'start',
			offsetDays: 10,
			beforeDays: 0,
			afterDays: 6
		};
		const p = await newProgram();
		for (const title of ['Follows', 'Moved']) {
			const step = await addStep(t.ctx(), p.id, { title, trigger });
			await newItem(step.id, title, [areaA]);
		}
		const due = async () =>
			(await listTasks(t.ctx(), { to: '2027-12-31' }))
				.map((found) => [found.title, found.dueStart, found.dueEnd])
				.sort();
		expect(await due()).toEqual([
			['Test: Follows', '2027-03-30', '2027-04-05'],
			['Test: Moved', '2027-03-30', '2027-04-05']
		]);

		const moved = (await listTasks(t.ctx(), {})).find((found) => found.title === 'Test: Moved')!;
		await rescheduleTask(t.ctx(), moved.id, { dueStart: '2027-05-01', dueEnd: '2027-05-03' });
		const [frost] = await listEvents(t.ctx(), { from: '2027-03-01', to: '2027-04-01' });
		await updateEvent(t.ctx(), frost.id, { actualStart: '2027-03-10', actualEnd: '2027-03-10' });
		expect(await due()).toEqual([
			['Test: Follows', '2027-03-20', '2027-03-26'],
			['Test: Moved', '2027-05-01', '2027-05-03']
		]);
		const run = await readRun(t.ctx(), p.id, 2027);
		expect(run.occurrences).toMatchObject([
			{ expectedOn: '2027-03-20', basis: { movedDays: -10, from: { happened: true } } },
			{ expectedOn: '2027-05-01', dueEnd: '2027-05-03', basis: { byHand: true } }
		]);
	});

	it('stays where it was put by hand, even when a rule then leaves nothing due', async () => {
		const p = await newProgram();
		const step = await addStep(t.ctx(), p.id, { trigger: on('04-01') });
		await addItem(t.ctx(), step.id, {
			payload: { label: 'Feed', subjects: [areaA], tags: ['n'] }
		});
		const [first] = await listTasks(t.ctx(), {});
		await rescheduleTask(t.ctx(), first.id, { dueStart: '2027-06-01', dueEnd: '2027-06-02' });
		use({ ...rule, kind: 'window', tag: 'n', subject: areaA, from: '03-01', to: '04-30' });
		await layOutAll(t.ctx());
		const before = await everything();
		expect(linesOf(await readRun(t.ctx(), p.id, 2027))).toMatchObject([{ leftOut: true }]);
		const kept = { dueStart: '2027-06-01', dueEnd: '2027-06-02', pinned: true };
		expect(await getTask(t.ctx(), first.id)).toMatchObject(kept);
		await layOutAll(t.ctx());
		expect(await everything()).toEqual(before);

		// Allowed there after all, it is the same task, and stays.
		use();
		await layOutAll(t.ctx());
		expect(linesOf(await readRun(t.ctx(), p.id, 2027))).toMatchObject([{ leftOut: false }]);
		expect(await getTask(t.ctx(), first.id)).toMatchObject(kept);
	});

	it('is read with its step in one query, however many tasks there are', async () => {
		const p = await newProgram();
		for (const day of ['04-01', '05-01', '06-01', '07-01']) {
			const step = await addStep(t.ctx(), p.id, { trigger: on(day) });
			await newItem(step.id, day, [areaA]);
		}
		const select = vi.spyOn(t.db, 'select');
		const tasks = await listTasks(t.ctx(), {});
		expect(tasks).toHaveLength(8);
		expect(tasks.every((found) => found.occurrence)).toBe(true);
		// The tasks, and what they stand for.
		expect(select).toHaveBeenCalledTimes(2);
		select.mockRestore();
	});
});

describe("the note on a step's task", () => {
	/** Round 1 on May 1, and a round that follows it and has to go down by August 15. */
	async function rounds() {
		use({ ...rule, kind: 'window', tag: 'n', subject: areaA, from: '05-01', to: '08-15' });
		const p = await newProgram();
		const first = await addStep(t.ctx(), p.id, { trigger: on('05-01') });
		await newItem(first.id, 'Lime', [areaA]);
		const second = await addStep(t.ctx(), p.id, {
			trigger: { kind: 'after', stepId: first.id, minDays: 28, maxDays: 42 }
		});
		const feed = await addItem(t.ctx(), second.id, {
			payload: { label: 'Feed', subjects: [areaA], tags: ['n'] }
		});
		const read = async () => (await readRun(t.ctx(), p.id, 2027)).occurrences;
		const [{ taskId: firstTask }, { taskId }] = await read();
		await updateTask(t.ctx(), taskId!, { notes: 'Gate code 12' });
		const choice = { itemId: feed.id, ruleKey: 'r', subject: areaA };
		return { p, firstTask: firstTask!, choice, read };
	}
	const late = { dueStart: '2027-08-01', dueEnd: '2027-08-03' };

	it('comes back with the task when moving another step took it away', async () => {
		const { p, firstTask, choice, read } = await rounds();
		await rescheduleTask(t.ctx(), firstTask, late);
		expect((await read())[1]).toMatchObject({ taskId: null, lines: [{ leftOut: true }] });
		const without = await everything();
		await layOutAll(t.ctx());
		expect(await everything()).toEqual(without);

		await keep(t.ctx(), p.id, choice);
		const { taskId } = (await read())[1];
		expect(await getTask(t.ctx(), taskId!)).toMatchObject({
			notes: 'Gate code 12',
			dueStart: '2027-08-29',
			pinned: false
		});
		const back = await everything();
		await layOutAll(t.ctx());
		expect(await everything()).toEqual(back);
	});

	it('comes back after the daily layout took it away, as it last was', async () => {
		const { p, choice, read } = await rounds();
		const august = t.ctx(undefined, new Date('2027-08-20T16:00:00Z'));
		await layOutAll(august);
		expect((await read())[1].taskId).toBeNull();
		await keep(august, p.id, choice);
		const { taskId } = (await read())[1];
		expect(await getTask(august, taskId!)).toMatchObject({ notes: 'Gate code 12' });

		// Taken off by hand, it does not come back with the next one.
		await updateTask(august, taskId!, { notes: '' });
		await takeBack(august, p.id, choice);
		expect((await read())[1].taskId).toBeNull();
		await keep(august, p.id, choice);
		expect(await getTask(august, (await read())[1].taskId!)).toMatchObject({ notes: '' });
	});

	it('comes back when its step had lost its day', async () => {
		const p = await newProgram();
		const step = await addStep(t.ctx(), p.id, { trigger: frostStep('first_fall_frost') });
		const lime = await newItem(step.id, 'Lime', [areaA]);
		const read = async () => (await readRun(t.ctx(), p.id, 2027)).occurrences[0];
		await updateTask(t.ctx(), (await read()).taskId!, { notes: 'Gate code 12' });
		await t.db.delete(event).where(eq(event.kind, 'first_fall_frost'));
		await deleteItem(t.ctx(), lime.id);
		expect((await read()).taskId).toBeNull();
		await ensureYardEvents(t.ctx(), 2027);
		await newItem(step.id, 'Potash', [areaA]);
		expect(await getTask(t.ctx(), (await read()).taskId!)).toMatchObject({ notes: 'Gate code 12' });
	});
});

describe('laying a run out', () => {
	it('changes nothing the second time', async () => {
		use(limit(1));
		const { p, step, item } = await oneStep({ subjects: [areaA, areaB], n: 2 });
		const next = await addStep(t.ctx(), p.id, {
			trigger: { kind: 'after', stepId: step.id, itemId: item.id, minDays: 28, maxDays: 42 }
		});
		await newItem(next.id, 'Lime', [areaB]);
		await layOutProgram(t.ctx(), p.id);
		const before = await everything();
		expect(before.occurrences).toHaveLength(4);
		await layOutProgram(t.ctx(), p.id);
		await layOutAll(t.ctx());
		expect(await everything()).toEqual(before);
	});

	it('keeps the best case it started with, until the program is changed', async () => {
		const { p, step } = await oneStep({
			trigger: {
				kind: 'event',
				series: 'last_spring_frost',
				edge: 'start',
				offsetDays: 0,
				beforeDays: 1,
				afterDays: 1
			}
		});
		const [frost] = await listEvents(t.ctx(), { from: '2027-03-01', to: '2027-04-01' });
		await updateEvent(t.ctx(), frost.id, { actualStart: '2027-03-25', actualEnd: '2027-03-25' });
		const first = async () => (await readRun(t.ctx(), p.id, 2027)).occurrences[0];
		expect(await first()).toMatchObject({
			expectedOn: '2027-03-25',
			baselineExpectedOn: '2027-03-20',
			baselineStart: '2027-03-19',
			baselineEnd: '2027-03-21',
			basis: { movedDays: 5 }
		});

		// New notes move no date, so what the step has moved is still told.
		await updateStep(t.ctx(), step.id, { notes: 'Go slowly.' });
		expect(await first()).toMatchObject({
			baselineExpectedOn: '2027-03-20',
			basis: { movedDays: 5 }
		});

		await addStep(t.ctx(), p.id, { trigger: on('05-01') });
		const rebased = await first();
		expect(rebased).toMatchObject({
			baselineExpectedOn: '2027-03-25',
			baselineStart: '2027-03-24',
			baselineEnd: '2027-03-26',
			basis: { movedDays: 0 }
		});
		await layOutAll(t.ctx());
		expect(await first()).toEqual(rebased);
	});

	it('raises a watering step in a dry spell, this year only, and takes it away when it rains', async () => {
		const days = Array.from({ length: 21 }, (_, i) => addDays('2027-02-22', i));
		await storeRain(
			t.ctx(),
			days.map((date) => ({ date, totalMm: 0.1 }))
		);
		const { p } = await oneStep({ trigger: dry });
		const raised = await listTasks(t.ctx(), {});
		expect(raised).toMatchObject([{ dueStart: '2027-03-15', dueEnd: '2027-03-19' }]);
		expect(raised[0].occurrence).toMatchObject({ season: 2027 });
		expect((await readRun(t.ctx(), p.id, 2028)).occurrences).toEqual([]);

		await storeRain(t.ctx(), [{ date: '2027-03-14', totalMm: 10 }]);
		await layOutAll(t.ctx());
		expect(await everything()).toEqual({ occurrences: [], lines: [], tasks: [] });
	});

	it('takes a dry spell with a day missing as not known', async () => {
		await storeRain(t.ctx(), [{ date: '2027-03-14', totalMm: 0 }]);
		await oneStep({ trigger: dry });
		expect(await listTasks(t.ctx(), {})).toEqual([]);
	});

	it('leaves a watering task as it is until the missing day is in', async () => {
		await noRain();
		await oneStep({ trigger: dry });
		const [raised] = await listTasks(t.ctx(), {});
		await updateTask(t.ctx(), raised.id, { notes: 'The back corner first.' });
		// What it is, leaving out the basis, which comes to say that its day has passed.
		const standing = async () => {
			const { occurrences, lines, tasks } = await everything();
			return { occurrences: occurrences.map((o) => ({ ...o, basis: null })), lines, tasks };
		};
		const before = await standing();
		expect(before.tasks).toMatchObject([
			{
				id: raised.id,
				notes: 'The back corner first.',
				dueStart: '2027-03-15',
				dueEnd: '2027-03-19'
			}
		]);

		// The rain of March 15 is not in yet.
		const nextDay = t.ctx(undefined, new Date('2027-03-16T16:00:00Z'));
		await layOutAll(nextDay);
		expect(await standing()).toEqual(before);

		await storeRain(nextDay, [{ date: '2027-03-15', totalMm: 0 }]);
		await layOutAll(nextDay);
		expect(await standing()).toEqual(before);

		await storeRain(nextDay, [{ date: '2027-03-15', totalMm: 10 }]);
		await layOutAll(nextDay);
		expect(await everything()).toEqual({ occurrences: [], lines: [], tasks: [] });
	});

	it('leaves an open step that loses its day as it is, and says so', async () => {
		const trigger: Trigger = {
			kind: 'event',
			series: 'first_fall_frost',
			edge: 'start',
			offsetDays: 0,
			beforeDays: 0,
			afterDays: 6
		};
		const { p, step } = await oneStep({ trigger });
		const before = await everything();
		await t.db.delete(event).where(eq(event.kind, 'first_fall_frost'));
		await layOutAll(t.ctx());

		expect(await everything()).toEqual(before);
		const run = await readRun(t.ctx(), p.id, 2027);
		expect(run.undated).toEqual([{ stepId: step.id, reason: 'no_event' }]);
		expect(run.occurrences).toMatchObject([{ stepId: step.id, expectedOn: '2027-11-10' }]);
		expect(run.occurrences[0].taskId).not.toBeNull();
	});

	it('logs a milestone that cannot be made, and dates the other steps', async () => {
		const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { p } = await oneStep();
		const step = await addStep(t.ctx(), p.id, {
			trigger: {
				kind: 'milestone',
				measure: 'soil_temp',
				direction: 'rises',
				value: 12.8,
				beforeDays: 0,
				afterDays: 7
			}
		});
		const run = await readRun(t.ctx(), p.id, 2027);
		expect(run.undated).toEqual([{ stepId: step.id, reason: 'no_event' }]);
		expect(run.occurrences).toHaveLength(1);
		expect(logged).toHaveBeenCalled();

		await updateStep(t.ctx(), step.id, {
			trigger: {
				kind: 'milestone',
				measure: 'soil_temp',
				direction: 'rises',
				value: 12.8,
				beforeDays: 0,
				afterDays: 7,
				fallback: '05-01'
			}
		});
		const dated = await readRun(t.ctx(), p.id, 2028);
		expect(dated.undated).toEqual([]);
		expect(dated.occurrences[1]).toMatchObject({
			expectedOn: '2028-05-01',
			basis: { from: { happened: false, expectedBy: 'fallback' } }
		});
		logged.mockRestore();
	});
});

describe('what has been done', () => {
	it('is kept when its step is deleted, and the rest is dropped', async () => {
		const { p, step } = await oneStep();
		await newItem(step.id, 'Lime', [areaA]);
		const [feed] = linesOf(await readRun(t.ctx(), p.id, 2027));
		await setDone(feed.id, '2027-03-14');
		await deleteStep(t.ctx(), step.id);

		const run = await readRun(t.ctx(), p.id, 2027);
		expect(run.occurrences).toMatchObject([
			{
				stepId: step.id,
				inProgram: false,
				state: 'done',
				closedOn: '2027-03-14',
				lines: [{ id: feed.id, state: 'done' }]
			}
		]);
		expect((await readRun(t.ctx(), p.id, 2028)).occurrences).toEqual([]);
		const [closed, ...others] = await listTasks(t.ctx(), {});
		expect(others).toEqual([]);
		expect(closed).toMatchObject({ status: 'done', completedOn: '2027-03-14' });
		expect(await listLog(t.ctx())).toMatchObject([
			{ taskId: closed.id, action: 'done', occurredOn: '2027-03-14' }
		]);
	});

	it('is kept when its item leaves the program or goes elsewhere', async () => {
		const { p, step, item } = await oneStep();
		const other = await newItem(step.id, 'Lime', [areaA]);
		const [feed, lime] = linesOf(await readRun(t.ctx(), p.id, 2027));
		await setDone(feed.id, '2027-03-14');
		await setDone(lime.id, '2027-03-14');
		await updateItem(t.ctx(), item.id, { payload: { label: 'Feed', subjects: [areaB] } });
		await deleteItem(t.ctx(), other.id);

		const lines = linesOf(await readRun(t.ctx(), p.id, 2027));
		const states = lines.map(({ itemId, subject, state }) => [itemId, subject, state]);
		expect(states).toHaveLength(3);
		expect(states).toEqual(
			expect.arrayContaining([
				[item.id, areaA, 'done'],
				[item.id, areaB, 'todo'],
				[other.id, areaA, 'done']
			])
		);
		expect(linesOf(await readRun(t.ctx(), p.id, 2028))).toMatchObject([{ subject: areaB }]);
	});

	it('closes a watering step that is no longer called for, and the rest then starts', async () => {
		await noRain();
		const { p } = await oneStep({ trigger: dry, subjects: [areaA, areaB] });
		const [first] = linesOf(await readRun(t.ctx(), p.id, 2027));
		await setSkipped(first.id);
		await rained();
		await layOutAll(t.ctx());
		const closed = { state: 'skipped', closedOn: '2027-03-15', lines: [{ id: first.id }] };
		const read = async () => (await readRun(t.ctx(), p.id, 2027)).occurrences;
		expect(await read()).toMatchObject([closed]);
		expect(linesOf(await readRun(t.ctx(), p.id, 2027))).toHaveLength(1);
		expect(await listTasks(t.ctx(), {})).toMatchObject([{ status: 'skipped' }]);
		expect((await listLog(t.ctx())).map((entry) => entry.action)).toEqual(['skipped']);

		// Dry again, but seven days have to pass first.
		await noRain('2027-03-15');
		await layOutAll(t.ctx());
		expect(await read()).toHaveLength(1);
		await noRain('2027-03-22');
		await layOutAll(t.ctx(undefined, new Date('2027-03-22T16:00:00Z')));
		expect(await read()).toMatchObject([closed, { number: 2, state: 'open' }]);
	});

	it('closes the step once nothing is left to do, and the next counts from that day', async () => {
		const { p, step, item } = await oneStep({ subjects: [areaA, areaB] });
		const next = await addStep(t.ctx(), p.id, {
			trigger: { kind: 'after', stepId: step.id, minDays: 28, maxDays: 42 }
		});
		await newItem(next.id, 'Lime', [areaA]);
		const [a, b] = linesOf(await readRun(t.ctx(), p.id, 2027));
		await setDone(a.id, '2027-03-10');
		await setDone(b.id, '2027-03-12');
		await layOutProgram(t.ctx(), p.id);

		const run = await readRun(t.ctx(), p.id, 2027);
		expect(run.occurrences).toMatchObject([
			{ state: 'done', closedOn: '2027-03-12' },
			{ state: 'open', expectedOn: '2027-04-09' }
		]);
		const before = await everything();
		await layOutProgram(t.ctx(), p.id);
		expect(await everything()).toEqual(before);
		expect(await listLog(t.ctx())).toHaveLength(1);
		await deleteItem(t.ctx(), item.id);
		expect((await readRun(t.ctx(), p.id, 2027)).occurrences[0]).toEqual(run.occurrences[0]);
	});

	it('closes the step where it was last put by hand', async () => {
		const { p } = await oneStep();
		const [line] = linesOf(await readRun(t.ctx(), p.id, 2027));
		const [found] = await listTasks(t.ctx(), {});
		await rescheduleTask(t.ctx(), found.id, { dueStart: '2027-03-12', dueEnd: '2027-03-13' });
		await setSkipped(line.id);
		await layOutAll(t.ctx());
		expect((await readRun(t.ctx(), p.id, 2027)).occurrences).toMatchObject([
			{ state: 'skipped', expectedOn: '2027-03-12', dueStart: '2027-03-12', dueEnd: '2027-03-13' }
		]);
	});

	it('closes the step without logging it again when its task is closed already', async () => {
		const { p } = await oneStep();
		const [line] = linesOf(await readRun(t.ctx(), p.id, 2027));
		const [found] = await listTasks(t.ctx(), {});
		await completeTask(t.ctx(), found.id, { on: '2027-03-14' });
		await setDone(line.id, '2027-03-14');
		await layOutAll(t.ctx());
		expect((await readRun(t.ctx(), p.id, 2027)).occurrences).toMatchObject([
			{ state: 'done', closedOn: '2027-03-14' }
		]);
		expect(await listLog(t.ctx())).toHaveLength(1);
	});

	it('does not change once its step is closed', async () => {
		const { p, step, item } = await oneStep();
		await t.db
			.update(occurrence)
			.set({ state: 'done', closedOn: '2027-03-14' })
			.where(eq(occurrence.expectedOn, '2027-04-01'));
		const before = (await readRun(t.ctx(), p.id, 2027)).occurrences;
		await updateStep(t.ctx(), step.id, { trigger: on('06-01') });
		await updateItem(t.ctx(), item.id, { payload: { label: 'Lime', subjects: [areaA, areaB] } });
		expect((await readRun(t.ctx(), p.id, 2027)).occurrences).toEqual(before);
		expect((await readRun(t.ctx(), p.id, 2028)).occurrences[0].expectedOn).toBe('2028-06-01');
	});
});

describe('an item deleted from the program', () => {
	it('is not planned again by a later dry spell', async () => {
		await noRain();
		const { p, step, item } = await oneStep({ trigger: dry });
		const other = await newItem(step.id, 'Edges', [areaA]);
		for (const line of linesOf(await readRun(t.ctx(), p.id, 2027))) {
			await setDone(line.id, '2027-03-15');
		}
		await t.db.update(occurrence).set({ state: 'done', closedOn: '2027-03-15' });
		await deleteItem(t.ctx(), item.id);

		await noRain('2027-03-25');
		await layOutAll(t.ctx(undefined, new Date('2027-03-25T16:00:00Z')));
		const { occurrences } = await readRun(t.ctx(), p.id, 2027);
		expect(occurrences).toHaveLength(2);
		expect(occurrences[0].lines).toHaveLength(2);
		expect(occurrences[1].lines.map((l) => l.itemId)).toEqual([other.id]);
	});

	it('keeps what was done on one area and drops the other, which still counts', async () => {
		use(limit(3));
		const { p, step, item } = await oneStep({ subjects: [areaA, areaB], n: 2 });
		const lime = await newItem(step.id, 'Lime', [areaB]);
		const onA = linesOf(await readRun(t.ctx(), p.id, 2027)).find((l) => l.subject === areaA)!;
		await setDone(onA.id, '2027-03-14');
		await deleteItem(t.ctx(), item.id);
		const run = await readRun(t.ctx(), p.id, 2027);
		const lines = linesOf(run).map((l) => [l.itemId, l.subject, l.state]);
		expect(lines).toHaveLength(2);
		expect(lines).toEqual(
			expect.arrayContaining([
				[item.id, areaA, 'done'],
				[lime.id, areaB, 'todo']
			])
		);
		expect(run.totals).toMatchObject([{ applied: 2, planned: 2 }]);
		const dueThisYear = async () =>
			(await listTasks(t.ctx(), { status: 'todo', to: '2027-12-31' })).length;
		expect(await dueThisYear()).toBe(1);

		await deleteItem(t.ctx(), lime.id);
		expect(linesOf(await readRun(t.ctx(), p.id, 2027)).map((l) => l.id)).toEqual([onA.id]);
		expect(await dueThisYear()).toBe(0);
	});

	it('leaves a step that has lost its day as well', async () => {
		const { p, step, item } = await oneStep({ trigger: frostStep('first_fall_frost') });
		const lime = await newItem(step.id, 'Lime', [areaA]);
		await t.db.delete(event).where(eq(event.kind, 'first_fall_frost'));
		await deleteItem(t.ctx(), item.id);
		const run = await readRun(t.ctx(), p.id, 2027);
		expect(run.undated).toHaveLength(1);
		expect(linesOf(run).map((l) => l.itemId)).toEqual([lime.id]);
		expect(await listTasks(t.ctx(), {})).toHaveLength(2);

		await deleteItem(t.ctx(), lime.id);
		expect(linesOf(await readRun(t.ctx(), p.id, 2027))).toEqual([]);
		expect(await listTasks(t.ctx(), {})).toEqual([]);
	});
});

describe('a task that is closed', () => {
	/** Completes this year's task, and gives what must not change from then on. */
	async function completed() {
		const [found] = await listTasks(t.ctx(), { to: '2027-12-31' });
		await completeTask(t.ctx(), found.id);
		const snapshot = async () => ({
			occurrence: await t.db.select().from(occurrence).where(eq(occurrence.taskId, found.id)),
			lines: await t.db
				.select()
				.from(occurrenceLine)
				.where(eq(occurrenceLine.occurrenceId, found.occurrence!.id)),
			task: await t.db.select().from(task).where(eq(task.id, found.id))
		});
		const before = await snapshot();
		expect(before.occurrence).toHaveLength(1);
		return { before, snapshot };
	}

	it('stays when its watering step is no longer called for', async () => {
		await noRain();
		await oneStep({ trigger: dry });
		const { before, snapshot } = await completed();
		await rained();
		await layOutAll(t.ctx());
		expect(await snapshot()).toEqual(before);
	});

	it('stays when everything in its step is left out', async () => {
		await oneStep({ n: 2 });
		const { before, snapshot } = await completed();
		use(limit(1));
		await layOutAll(t.ctx());
		expect(await snapshot()).toEqual(before);
	});

	it('keeps its dates when its event moves', async () => {
		await oneStep({ trigger: frostStep('last_spring_frost') });
		const { before, snapshot } = await completed();
		const [frost] = await listEvents(t.ctx(), { from: '2027-03-01', to: '2027-04-01' });
		await updateEvent(t.ctx(), frost.id, { actualStart: '2027-03-10', actualEnd: '2027-03-10' });
		expect(await snapshot()).toEqual(before);
	});

	it('stays when it is being closed as its run is laid out', async () => {
		await noRain();
		await oneStep({ trigger: dry });
		const [found] = await listTasks(t.ctx(), {});
		await rained();
		let layout: Promise<void> | undefined;
		await t.db.transaction(async (tx) => {
			await completeTask({ ...t.ctx(), db: tx }, found.id);
			layout = layOutAll(t.ctx());
			await blocked();
		});
		await layout;
		expect(await getTask(t.ctx(), found.id)).toMatchObject({ status: 'done' });
	});
});

describe('what the module or the yard no longer takes', () => {
	it('is reported, for an item it does not accept, and the rest goes on', async () => {
		const { p, item } = await oneStep();
		const second = await addStep(t.ctx(), p.id, { trigger: on('05-01') });
		await newItem(second.id, 'Lime', [areaA]);
		await t.db
			.update(programItem)
			.set({ payload: { nonsense: true } })
			.where(eq(programItem.id, item.id));
		await layOutProgram(t.ctx(), p.id);

		const { occurrences } = await readRun(t.ctx(), p.id, 2027);
		expect(occurrences).toMatchObject([
			{
				expectedOn: '2027-04-01',
				lines: [
					{
						label: 'Item 1',
						leftOut: false,
						findings: [
							{
								ruleKey: 'engine:payload',
								kind: 'module',
								effect: 'warning',
								reason: 'This item no longer fits what the module expects. Edit it.'
							}
						]
					}
				]
			},
			{ expectedOn: '2027-05-01', lines: [{ label: 'Lime', findings: [] }] }
		]);
	});

	it('is dropped, for the lines of an archived area', async () => {
		const { p } = await oneStep({ subjects: [areaA, areaB] });
		await archiveArea(t.ctx(), areaB);
		await layOutAll(t.ctx());
		expect(linesOf(await readRun(t.ctx(), p.id, 2027))).toMatchObject([{ subject: areaA }]);
		expect((await listTasks(t.ctx(), {}))[0]).toMatchObject({
			areaId: areaA,
			occurrence: { linesTotal: 1 }
		});
	});
});

describe('runs that share a subject', () => {
	const leftOut = async (programId: string, season: number) =>
		linesOf(await readRun(t.ctx(), programId, season)).map((l) => l.leftOut);

	it('are laid out next year after this year, so a limit sees both', async () => {
		use(limit(3));
		const { p } = await oneStep({ trigger: on('12-20'), n: 2 });
		const january = await addStep(t.ctx(), p.id, { trigger: on('01-20'), position: 1 });
		await newItem(january.id, 'Winter feed', [areaA], 2);
		// In December 2027 both fit: each falls in a year of its own.
		const december = t.ctx(undefined, new Date('2027-12-21T16:00:00Z'));
		await t.db
			.update(occurrence)
			.set({ state: 'skipped' })
			.where(eq(occurrence.expectedOn, '2027-01-20'));
		await layOutAll(december);
		const of = async (stepId: string) =>
			(await readRun(t.ctx(), p.id, 2028)).occurrences.find((o) => o.stepId === stepId)!.lines[0];
		expect((await of(january.id)).leftOut).toBe(false);

		// Still to do in January, last year's now counts in the new year, and comes first.
		await layOutAll(t.ctx(undefined, new Date('2028-01-05T16:00:00Z')));
		expect(await of(january.id)).toMatchObject({
			leftOut: true,
			findings: [{ figures: { wouldReach: 4, max: 3 } }]
		});
	});

	it('give way to the older program, which does not give way to them', async () => {
		use(limit(3));
		const second = await oneStep({ trigger: on('04-01'), n: 2, minutes: 5 });
		expect(await leftOut(second.p.id, 2027)).toEqual([false]);
		// Older, though it comes later in the year and was laid out last.
		const first = await oneStep({ trigger: on('06-01'), n: 2 });
		expect(await leftOut(first.p.id, 2027)).toEqual([false]);
		expect(await leftOut(second.p.id, 2027)).toEqual([true]);

		// Changing the newer one leaves the older alone.
		await updateStep(t.ctx(), second.step.id, { trigger: on('03-20') });
		expect(await leftOut(first.p.id, 2027)).toEqual([false]);
		expect(await leftOut(second.p.id, 2027)).toEqual([true]);

		// Taking the older one's away makes room.
		await deleteStep(t.ctx(), first.step.id);
		expect(await leftOut(second.p.id, 2027)).toEqual([false]);
	});

	it('count what any other has done, the newer ones too', async () => {
		use(limit(3));
		const older = await oneStep({ n: 2 });
		const newer = await oneStep({ n: 2, minutes: 5 });
		const [line] = linesOf(await readRun(t.ctx(), newer.p.id, 2027));
		await setDone(line.id, '2027-03-14');
		await layOutProgram(t.ctx(), older.p.id);
		const run = await readRun(t.ctx(), older.p.id, 2027);
		expect(linesOf(run)).toMatchObject([{ leftOut: true }]);
		expect(run.totals).toMatchObject([{ applied: 2, planned: 2, max: 3 }]);

		// By what it was on its day, when that was kept.
		await t.db
			.update(occurrenceLine)
			.set({ facts: { label: 'Less', subjects: [areaA], tags: [], contributions: [] } })
			.where(eq(occurrenceLine.id, line.id));
		await layOutProgram(t.ctx(), older.p.id);
		expect(await leftOut(older.p.id, 2027)).toEqual([false]);
	});

	it('are only laid out on their own when asked not to go on', async () => {
		use(limit(3));
		const older = await oneStep({ n: 2 });
		const newer = await oneStep({ n: 2, minutes: 5 });
		expect(await leftOut(newer.p.id, 2027)).toEqual([true]);
		await t.db
			.update(programItem)
			.set({ payload: { label: 'Feed', subjects: [areaA] } })
			.where(eq(programItem.id, older.item.id));
		const [run] = await t.db
			.select()
			.from(programRun)
			.where(and(eq(programRun.programId, older.p.id), eq(programRun.season, 2027)));
		await layOutRun(t.ctx(), run.id, { cascade: false });
		expect(await leftOut(newer.p.id, 2027)).toEqual([true]);
		await layOutRun(t.ctx(), run.id);
		expect(await leftOut(newer.p.id, 2027)).toEqual([false]);
	});

	it('are left alone once their program is archived, and plan nothing for others', async () => {
		use(limit(3));
		const older = await oneStep({ n: 2 });
		const newer = await oneStep({ n: 2, minutes: 5 });
		await t.db.update(program).set({ archivedAt: t.ctx().now }).where(eq(program.id, older.p.id));
		const before = (await readRun(t.ctx(), older.p.id, 2027)).occurrences;
		await updateStep(t.ctx(), older.step.id, { trigger: on('08-01') });
		await layOutAll(t.ctx());
		expect((await readRun(t.ctx(), older.p.id, 2027)).occurrences).toEqual(before);
		expect(await leftOut(newer.p.id, 2027)).toEqual([false]);
	});

	it('are laid out again when a newer one has done something', async () => {
		use(limit(3));
		const older = await oneStep({ n: 2 });
		const newer = await oneStep({ n: 2, minutes: 5 });
		const [line] = linesOf(await readRun(t.ctx(), newer.p.id, 2027));
		await setDone(line.id, '2027-03-14');
		await layOutProgram(t.ctx(), newer.p.id);
		expect(linesOf(await readRun(t.ctx(), older.p.id, 2027))).toMatchObject([
			{ leftOut: true, findings: [{ figures: { wouldReach: 4, max: 3 } }] }
		]);
	});

	it('count what was recorded when a line was done', async () => {
		const older = await oneStep();
		const newer = await oneStep({ minutes: 5 });
		const describe = vi.spyOn(modules.test, 'describe');
		const [line] = linesOf(await readRun(t.ctx(), newer.p.id, 2027));
		await setDone(line.id, '2027-03-14');
		await t.db
			.update(occurrenceLine)
			.set({ details: { pounds: 4 } })
			.where(eq(occurrenceLine.id, line.id));
		describe.mockClear();
		await layOutProgram(t.ctx(), older.p.id, { cascade: false });
		expect(describe.mock.calls.map((call) => call[3])).toContainEqual({ pounds: 4 });
	});

	it('wait for a frost date being confirmed before any run is held', async () => {
		await oneStep({ trigger: frostStep('last_spring_frost') });
		let saving: Promise<unknown> | undefined;
		await t.db.transaction(async (tx) => {
			await tx
				.select()
				.from(event)
				.where(and(eq(event.kind, 'first_fall_frost'), eq(event.year, 2027)))
				.for('update');
			saving = saveYard(t.ctx(), { ...home, lastSpringFrost: '03-25', firstFallFrost: '11-15' });
			await blocked();
			// As confirming the date goes on to do. A run held by then would never be let go.
			await tx.select().from(programRun).for('update', { noWait: true });
		});
		await saving;
		await saveYard(t.ctx(), home);
	});

	it('are laid out by one at a time', async () => {
		const { p } = await oneStep();
		await t.db.delete(occurrence);
		await t.db.delete(task);
		await Promise.all([
			layOutProgram(t.ctx(), p.id),
			layOutAll(t.ctx()),
			layOutProgram(t.ctx(), p.id)
		]);
		expect(await t.db.$count(occurrence)).toBe(2);
		expect(await t.db.$count(task)).toBe(2);
	});

	it('can be changed two at a time', async () => {
		const first = await oneStep();
		const second = await oneStep({ minutes: 5 });
		// As at the turn of the year, before the daily job: both changes have runs to make.
		await t.db.delete(occurrence);
		await t.db.delete(programRun);
		await Promise.all(
			[second, first, second, first].map(({ step }, i) =>
				updateStep(t.ctx(), step.id, { trigger: on(`0${5 + i}-01`) })
			)
		);
		expect(await t.db.$count(programRun)).toBe(4);
		expect(await t.db.$count(occurrence)).toBe(4);
	});
});

describe('a year that is over', () => {
	it('takes no step added since, and keeps laying out what is still open', async () => {
		const { p } = await oneStep({ trigger: on('12-20') });
		const newYear = t.ctx(undefined, new Date('2028-01-05T16:00:00Z'));
		await addStep(newYear, p.id, { trigger: on('06-01') });
		const run = await readRun(newYear, p.id, 2027);
		expect(run.occurrences).toMatchObject([{ expectedOn: '2027-12-20', basis: { overdue: true } }]);
		expect((await readRun(newYear, p.id, 2028)).occurrences).toHaveLength(2);
	});

	describe('with a step that has nothing due', () => {
		const at = (day: string) => t.ctx(undefined, new Date(`${day}T16:00:00Z`));
		const newYear = '2028-01-05';
		const summer = () =>
			use({ ...rule, kind: 'window', tag: 'n', subject: areaA, from: '05-01', to: '08-15' });

		/** Round 4 on August 10, whose feed has to go down by August 15, and a round that follows it. */
		async function rounds() {
			summer();
			const p = await newProgram();
			const round4 = await addStep(t.ctx(), p.id, { trigger: on('08-10') });
			const feed = await addItem(t.ctx(), round4.id, {
				payload: { label: 'Feed', subjects: [areaA], tags: ['n'] }
			});
			const lime = await newItem(round4.id, 'Lime', [areaA]);
			const round5 = await addStep(t.ctx(), p.id, {
				trigger: { kind: 'after', stepId: round4.id, minDays: 28, maxDays: 42 }
			});
			await newItem(round5.id, 'Potash', [areaA]);
			const old = async (day = newYear) => (await readRun(at(day), p.id, 2027)).occurrences;
			return { p, feed, lime, old };
		}
		/** The runs that can still change, in the order they are placed. */
		const placed = async (day: string) => (await runsInOrder(at(day))).map((run) => run.season);

		it('closes it as skipped, and the new year is not placed behind it', async () => {
			const { lime, old } = await rounds();
			await deleteItem(t.ctx(), lime.id);
			await layOutAll(at('2027-08-20'));
			expect(await old('2027-08-20')).toMatchObject([
				{ state: 'open', taskId: null, lines: [{ state: 'todo', leftOut: true }] },
				{ state: 'open', expectedOn: '2027-09-07' }
			]);
			const [, next] = await old('2027-08-20');
			await completeTask(at('2027-09-07'), next.taskId!);
			await layOutAll(at('2027-12-31'));
			expect((await old('2027-12-31'))[0].state).toBe('open');
			expect(await placed('2027-12-31')).toEqual([2027, 2028]);

			const told = vi.spyOn(modules.test, 'onLine');
			await layOutAll(at(newYear));
			const closed = await old();
			expect(closed).toMatchObject([
				{
					state: 'skipped',
					closedOn: newYear,
					expectedOn: '2027-08-10',
					taskId: null,
					lines: [{ state: 'skipped', leftOut: true, findings: [{ ruleKey: 'r' }] }]
				},
				{ state: 'done', closedOn: '2027-09-07' }
			]);
			// As it is told when somebody skips one.
			expect(told.mock.calls.map(([, change]) => [change.kind, change.lineId])).toEqual([
				['skipped', closed[0].lines[0].id]
			]);
			expect(await placed(newYear)).toEqual([2028]);

			const before = await everything();
			await layOutAll(at(newYear));
			expect(await everything()).toEqual(before);
			// Nor does it come back once its window opens again.
			await layOutAll(at('2028-05-02'));
			expect(await old('2028-05-02')).toEqual(closed);
		});

		it('closes it as done on its latest done line when it is partly done', async () => {
			const { old } = await rounds();
			const [feed, lime] = (await old('2027-08-12'))[0].lines;
			await markDone(at('2027-08-12'), { lineId: lime.id });
			await layOutAll(at(newYear));
			expect((await old())[0]).toMatchObject({
				state: 'done',
				closedOn: '2027-08-12',
				lines: [
					{ id: feed.id, state: 'skipped', leftOut: true },
					{ id: lime.id, state: 'done', doneOn: '2027-08-12' }
				]
			});
			const before = await everything();
			await layOutAll(at(newYear));
			expect(await everything()).toEqual(before);
		});

		it('closes one a yearly limit left out, though the new year has room for it', async () => {
			use(limit(4));
			const p = await newProgram();
			const april = await addStep(t.ctx(), p.id, { trigger: on('04-01') });
			await newItem(april.id, 'Spring feed', [areaA], 4);
			const round4 = await addStep(t.ctx(), p.id, { trigger: on('08-10') });
			await newItem(round4.id, 'Feed', [areaA], 1);
			const round5 = await addStep(t.ctx(), p.id, {
				trigger: { kind: 'after', stepId: round4.id, minDays: 28, maxDays: 42 }
			});
			await newItem(round5.id, 'Potash', [areaA]);
			const read = async (day: string, year: number) =>
				(await readRun(at(day), p.id, year)).occurrences;
			await completeTask(at('2027-04-01'), (await read('2027-04-01', 2027))[0].taskId!);
			await layOutAll(at('2027-12-31'));
			const old = await read('2027-12-31', 2027);
			const next = await read('2027-12-31', 2028);
			expect(old).toMatchObject([
				{ state: 'done' },
				{ state: 'open', taskId: null, lines: [{ leftOut: true }] },
				{ state: 'open', expectedOn: '2027-09-07' }
			]);
			expect(next[0]).toMatchObject({ expectedOn: '2028-04-01', lines: [{ leftOut: false }] });

			await layOutAll(at('2028-01-01'));
			const now = await read('2028-01-01', 2027);
			expect(now[1]).toMatchObject({
				state: 'skipped',
				closedOn: '2028-01-01',
				taskId: null,
				lines: [{ state: 'skipped', findings: [{ figures: { wouldReach: 5, max: 4 } }] }]
			});
			expect([now[0], now[2]]).toEqual([old[0], old[2]]);
			expect(await read('2028-01-01', 2028)).toEqual(next);
			const before = await everything();
			await layOutAll(at('2028-01-01'));
			expect(await everything()).toEqual(before);

			// Round 5 was due, and holds the old run open until it is dealt with.
			await completeTask(at('2028-01-01'), now[2].taskId!);
			expect(await placed('2028-01-01')).toEqual([2028]);
		});

		it('closes one that an older program had left no room for as its year ended', async () => {
			use(limit(4));
			await oneStep({ trigger: on('06-01'), n: 4 });
			const newer = await oneStep({ trigger: on('08-10'), n: 1, minutes: 5 });
			const old = async () => (await readRun(at(newYear), newer.p.id, 2027)).occurrences;
			await layOutAll(at('2027-12-31'));
			expect(await old()).toMatchObject([{ state: 'open', taskId: null }]);
			// The older one's is overdue, and now counts in the new year.
			await layOutAll(at('2028-01-01'));
			expect(await old()).toMatchObject([{ state: 'skipped', taskId: null }]);
		});

		it('closes two together on the days they then have', async () => {
			summer();
			const p = await newProgram();
			const feedOn = async (trigger: Trigger) => {
				const step = await addStep(t.ctx(), p.id, { trigger });
				const payload = { label: 'Feed', subjects: [areaA], tags: ['n'] };
				return { step, item: await addItem(t.ctx(), step.id, { payload }) };
			};
			const next = (stepId: string): Trigger => ({
				kind: 'after',
				stepId,
				minDays: 28,
				maxDays: 42
			});
			const round4 = await feedOn(on('08-10'));
			const round5 = await feedOn(next(round4.step.id));
			const round6 = await addStep(t.ctx(), p.id, { trigger: next(round5.step.id) });
			await newItem(round6.id, 'Potash', [areaA]);
			const choice = { itemId: round4.item.id, ruleKey: 'r', subject: areaA };
			await keep(t.ctx(), p.id, choice);
			await layOutAll(at('2027-12-31'));
			const old = async () => (await readRun(at(newYear), p.id, 2027)).occurrences;
			expect((await old())[1].expectedOn).toBe('2028-01-28');

			await takeBack(at(newYear), p.id, choice);
			expect(await old()).toMatchObject([
				{ state: 'skipped', expectedOn: '2027-08-10' },
				{
					state: 'skipped',
					expectedOn: '2027-09-07',
					dueStart: '2027-09-07',
					dueEnd: '2027-09-21',
					basis: { movedDays: 0, from: { date: '2027-08-10' } }
				},
				{ state: 'open', expectedOn: '2027-10-05' }
			]);
		});

		it('leaves one that still has something due, with its task', async () => {
			const { old } = await rounds();
			const [{ taskId }] = await old('2027-08-12');
			await layOutAll(at(newYear));
			expect((await old())[0]).toMatchObject({
				state: 'open',
				taskId,
				lines: [
					{ state: 'todo', leftOut: true },
					{ state: 'todo', leftOut: false }
				]
			});
			expect(await getTask(at(newYear), taskId!)).toMatchObject({ status: 'todo' });
			expect(await placed(newYear)).toEqual([2027, 2028]);
		});

		it('leaves one whose task was put there by hand', async () => {
			const { lime, old } = await rounds();
			await deleteItem(t.ctx(), lime.id);
			const [{ taskId }] = await old('2027-08-12');
			const window = { dueStart: '2027-09-01', dueEnd: '2027-09-03' };
			await rescheduleTask(at('2027-08-12'), taskId!, window);
			await layOutAll(at(newYear));
			expect((await old())[0]).toMatchObject({ state: 'open', taskId });
			expect(await getTask(at(newYear), taskId!)).toMatchObject({ ...window, status: 'todo' });
		});
	});
});

describe('what a module finds itself', () => {
	it('is asked again once what it leaves out has moved the steps after', async () => {
		const today = t.ctx(undefined, new Date('2027-06-20T16:00:00Z'));
		const p = await newProgram();
		const first = await addStep(t.ctx(), p.id, { trigger: on('05-01') });
		const feed = await newItem(first.id, 'Feed', [areaA]);
		const second = await addStep(t.ctx(), p.id, {
			trigger: { kind: 'after', stepId: first.id, minDays: 60, maxDays: 70 }
		});
		const lime = await newItem(second.id, 'Lime', [areaA]);
		const found = {
			kind: 'module' as const,
			reason: 'No.',
			sourceUrl: '',
			figures: {},
			kept: false
		};
		// It is against the first step, and against the second only from August.
		modules.test.findings = (_ctx, _run, lines) =>
			Promise.resolve(
				lines
					.filter((l) => l.itemId === feed.id || (l.itemId === lime.id && l.on >= '2027-08-01'))
					.map(({ itemId, subject }) => ({
						...found,
						ruleKey: 'own',
						effect: 'left_out' as const,
						itemId,
						subject
					}))
			);
		await layOutProgram(today, p.id);
		expect((await readRun(today, p.id, 2027)).occurrences).toMatchObject([
			{ taskId: null, lines: [{ leftOut: true }] },
			{ expectedOn: '2027-06-30', lines: [{ leftOut: false, findings: [] }] }
		]);
	});

	it('leaves a step behind with its year when it was against it as that ended', async () => {
		const { p, item } = await oneStep({ trigger: on('08-10') });
		modules.test.findings = (_ctx, _run, lines) =>
			Promise.resolve(
				lines
					.filter((l) => l.itemId === item.id && l.on >= '2027-11-01' && l.on <= '2027-12-31')
					.map(({ itemId, subject }) => ({
						ruleKey: 'own',
						kind: 'module' as const,
						effect: 'left_out' as const,
						itemId,
						subject,
						reason: 'No.',
						sourceUrl: '',
						figures: {},
						kept: false
					}))
			);
		const newYear = t.ctx(undefined, new Date('2028-01-01T16:00:00Z'));
		await layOutAll(newYear);
		expect((await readRun(newYear, p.id, 2027)).occurrences).toMatchObject([
			{ state: 'skipped', lines: [{ state: 'skipped', findings: [{ ruleKey: 'own' }] }] }
		]);
	});
});

describe('reading a run', () => {
	it('gives its lines, findings, totals and reasons', async () => {
		use(limit(3));
		const { p, step, item } = await oneStep({ n: 2 });
		const late = await addStep(t.ctx(), p.id, { title: 'Late', trigger: on('06-01') });
		await newItem(late.id, 'More', [areaA], 2);
		const run = await readRun(t.ctx(), p.id, 2027);
		const text = expect.any(String) as string;
		expect(run).toEqual({
			programId: p.id,
			season: 2027,
			undated: [],
			totals: [{ ruleKey: 'r', subject: areaA, applied: 0, planned: 2, max: 3 }],
			occurrences: [
				{
					id: text,
					stepId: step.id,
					title: 'Step 1',
					number: 1,
					state: 'open',
					closedOn: null,
					expectedOn: '2027-04-01',
					dueStart: '2027-04-01',
					dueEnd: '2027-04-14',
					baselineExpectedOn: '2027-04-01',
					baselineStart: '2027-04-01',
					baselineEnd: '2027-04-14',
					basis: { trigger: 'date', byHand: false, overdue: false, movedDays: 0 },
					taskId: text,
					inProgram: true,
					lines: [
						{
							id: text,
							itemId: item.id,
							subject: areaA,
							label: 'Feed',
							payload: item.payload,
							state: 'todo',
							doneOn: null,
							details: {},
							leftOut: false,
							findings: []
						}
					]
				},
				expect.objectContaining({ stepId: late.id, title: 'Late', taskId: null })
			]
		});
		expect(run.occurrences[1].lines).toMatchObject([
			{ leftOut: true, findings: [{ figures: { wouldReach: 4, max: 3 }, reason: 'Too much.' }] }
		]);
	});

	it('is refused when there is none', async () => {
		const { p } = await oneStep();
		await expect(readRun(t.ctx(), p.id, 2031)).rejects.toMatchObject({ code: 'not_found' });
	});
});

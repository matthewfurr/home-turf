import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Entry, Rule } from '../../engine/types';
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
	task
} from '../db/schema';
import { modules, type ModuleRegistry } from '../engine/modules';
import { setupTestDb } from '../testing/db';
import { testModule } from '../testing/engine-module';
import { createArea } from './areas';
import { askAbout, keep, takeBack } from './choices';
import { ensureYardEvents } from './events';
import { addItem, addStep, createProgram, deleteItem, deleteStep } from './programs';
import { layOutProgram, readRun, type RunView } from './runs';
import { completeTask, getTask, listTasks } from './tasks';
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
let registry: ModuleRegistry;
let p: { id: string };
let stepId: string;
let itemId: string;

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
	await t.db.delete(event);
	await ensureYardEvents(t.ctx(), 2027);
	await ensureYardEvents(t.ctx(), 2028);
	areaA = (await createArea(t.ctx(), { name: 'A', kind: 'lawn' })).id;
	areaB = (await createArea(t.ctx(), { name: 'B', kind: 'lawn' })).id;
	use(limit());
	({ p, stepId, itemId } = await feeding());
});
afterAll(async () => {
	delete modules.test;
	delete modules.other;
	await t?.drop();
});

/** Registers the test module, since an event or a task has no registry to pass on. */
function use(...rules: Rule[]) {
	registry = testModule({ rules }).registry;
	modules.test = registry.test;
}

function limit(key = 'feed:A', max = 4): Rule {
	return {
		key,
		reason: 'Too much.',
		sourceUrl: 'https://example.com/rule',
		kind: 'limit',
		measure: 'n',
		subject: areaA,
		max
	};
}

const addFeed = (toStep: string, amount: number) =>
	addItem(t.ctx(), toStep, {
		payload: { label: 'Feed', subjects: [areaA], adds: [{ measure: 'n', amount }] }
	});

/** A program whose one step holds one item, which is more than the rule allows. */
async function feeding(minutes = 0, module = 'test') {
	// Of two programs the older is placed first, so a second one has to be made later.
	const at = new Date(t.ctx().now.getTime() + minutes * 60_000);
	const made = await createProgram(t.ctx(undefined, at), { module, name: 'Lawn' });
	const step = await addStep(t.ctx(), made.id, {
		trigger: { kind: 'date', on: '04-01', windowDays: 14 }
	});
	const item = await addFeed(step.id, 5);
	return { p: made, stepId: step.id, itemId: item.id };
}

const choice = (ruleKey = 'feed:A') => ({ itemId, ruleKey, subject: areaA });
const run = (season = 2027) => readRun(t.ctx(), p.id, season, registry);
const linesOf = (view: RunView) => view.occurrences.flatMap((o) => o.lines);
const line = (view: RunView, item = itemId) => linesOf(view).find((l) => l.itemId === item)!;
const chosen = () => t.db.select().from(findingChoice);

const application = (amount: number, subject = areaA): Entry => ({
	on: '2027-03-15',
	subject,
	tags: [],
	contributions: [{ measure: 'n', amount }]
});
const ask = (amount: number, subject = areaA) =>
	askAbout(t.ctx(), 'test', application(amount, subject), registry);

describe('keeping an item', () => {
	it('puts a left-out line back in when it is kept, and takes it out again when that is undone', async () => {
		expect(line(await run()).leftOut).toBe(true);
		await keep(t.ctx(), p.id, choice());
		expect(line(await run())).toMatchObject({ leftOut: false, findings: [{ kept: true }] });
		expect(await listTasks(t.ctx(), {})).toHaveLength(2);
		await takeBack(t.ctx(), p.id, choice());
		expect(line(await run()).leftOut).toBe(true);
		expect(await listTasks(t.ctx(), {})).toEqual([]);
	});

	it('holds for next year’s run too', async () => {
		await keep(t.ctx(), p.id, choice());
		expect(line(await run(2028))).toMatchObject({ leftOut: false, findings: [{ kept: true }] });
	});

	it('does not reopen a step that is already done', async () => {
		const small = await addFeed(stepId, 1);
		const [first] = await listTasks(t.ctx(), {});
		await completeTask(t.ctx(), first.id);
		await keep(t.ctx(), p.id, choice());
		const after = await run();
		expect(after.occurrences).toMatchObject([{ state: 'done' }]);
		expect(line(after)).toMatchObject({ state: 'todo', leftOut: true });
		expect(line(after, small.id).state).toBe('done');
		expect((await getTask(t.ctx(), first.id)).status).toBe('done');
	});

	it('says who kept it', async () => {
		await keep(t.ctx(), p.id, choice());
		const ctx = t.ctx();
		expect(ctx.actor.type).toBe('user');
		expect(await chosen()).toMatchObject([
			{
				actorType: 'user',
				actorId: ctx.actor.type === 'system' ? null : ctx.actor.id,
				actorName: ctx.actor.type === 'system' ? '' : ctx.actor.name,
				decidedAt: ctx.now
			}
		]);
	});

	it('changes nothing the second time', async () => {
		await keep(t.ctx(), p.id, choice());
		const before = { choices: await chosen(), run: await run() };
		await keep(t.ctx(undefined, new Date(t.ctx().now.getTime() + 60_000)), p.id, choice());
		expect({ choices: await chosen(), run: await run() }).toEqual(before);
		expect(before.choices).toHaveLength(1);
	});

	it('takes back a choice that was never made without complaint', async () => {
		await expect(takeBack(t.ctx(), p.id, choice())).resolves.toBeUndefined();
		expect(line(await run()).leftOut).toBe(true);
	});

	it('refuses an item of another program', async () => {
		const other = await feeding();
		const notHere = { code: 'not_found' };
		const theirs = { ...choice(), itemId: other.itemId };
		await expect(keep(t.ctx(), p.id, theirs)).rejects.toMatchObject(notHere);
		await expect(takeBack(t.ctx(), p.id, theirs)).rejects.toMatchObject(notHere);
		expect(await chosen()).toEqual([]);
	});

	it('refuses a removed item, and text that cannot be stored', async () => {
		for (const bad of [{ ruleKey: 'a\0' }, { subject: 'a\0' }]) {
			await expect(keep(t.ctx(), p.id, { ...choice(), ...bad })).rejects.toMatchObject({
				code: 'invalid'
			});
		}
		await deleteItem(t.ctx(), itemId);
		await expect(keep(t.ctx(), p.id, choice())).rejects.toMatchObject({ code: 'not_found' });
	});

	it('refuses an item whose step is removed', async () => {
		await deleteStep(t.ctx(), stepId);
		await expect(keep(t.ctx(), p.id, choice())).rejects.toMatchObject({ code: 'not_found' });
		expect(await chosen()).toEqual([]);
	});

	it('is remembered when made before there is anything to find', async () => {
		use();
		await keep(t.ctx(), p.id, choice());
		expect(line(await run()).findings).toEqual([]);
		use(limit());
		await layOutProgram(t.ctx(), p.id);
		expect(line(await run())).toMatchObject({ leftOut: false, findings: [{ kept: true }] });
	});
});

describe('asking about something outside a program', () => {
	it('tells what an application on its own would meet', async () => {
		expect(await ask(5)).toMatchObject([
			{ kind: 'limit', effect: 'left_out', figures: { wouldReach: 5, max: 4 } }
		]);
	});

	it('counts what has been done and what the module knows of, but not what is only planned', async () => {
		await keep(t.ctx(), p.id, choice());
		// The kept line is still only planned.
		expect(await ask(3)).toEqual([]);

		await setDone(line(await run()).id, '2027-03-10');
		expect(await ask(3)).toMatchObject([{ figures: { wouldReach: 8 } }]);

		registry.test.outside = () => Promise.resolve([application(0.5)]);
		expect(await ask(3)).toMatchObject([{ figures: { wouldReach: 8.5 } }]);
	});

	it('uses the rules of every program on the subject, each rule once', async () => {
		await feeding(1);
		const asked: string[] = [];
		registry.test.rules = (_ctx, { programId }) => {
			asked.push(programId);
			return Promise.resolve([limit(), limit(programId === p.id ? 'first' : 'second')]);
		};
		expect((await ask(5)).map((f) => f.ruleKey)).toEqual(['feed:A', 'first', 'second']);
		expect(asked).toHaveLength(2);
	});

	it('counts what a program of another module has done on the subject', async () => {
		registry.other = { ...testModule().registry.test, id: 'other' };
		modules.other = registry.other;
		const theirs = await feeding(1, 'other');
		await keep(t.ctx(), theirs.p.id, { ...choice(), itemId: theirs.itemId });
		const done = line(await readRun(t.ctx(), theirs.p.id, 2027, registry), theirs.itemId);
		await setDone(done.id, '2027-03-10');
		expect(await ask(3)).toMatchObject([{ figures: { wouldReach: 8 } }]);
	});

	it('takes no rule from an archived program, but counts what it has done', async () => {
		await keep(t.ctx(), p.id, choice());
		await setDone(line(await run()).id, '2027-03-10');
		await t.db.update(program).set({ archivedAt: t.ctx().now }).where(eq(program.id, p.id));
		expect(await ask(3)).toEqual([]);

		await feeding(1);
		expect(await ask(3)).toMatchObject([{ figures: { wouldReach: 8 } }]);
	});

	it('takes the rules of a program that has no line on the subject yet', async () => {
		await t.db.delete(occurrence);
		expect(await ask(5)).toMatchObject([{ ruleKey: 'feed:A' }]);
	});

	it('applies both of two rules that one program gives under one key', async () => {
		use(limit('feed:A', 4), limit('feed:A', 2));
		expect(await ask(5)).toMatchObject([{ figures: { max: 4 } }, { figures: { max: 2 } }]);
	});

	it('refuses an entry that cannot be read', async () => {
		const bad: Partial<Entry>[] = [
			{ on: 'tomorrow' },
			{ subject: 'a\0' },
			{ tags: ['a\0'] },
			{ contributions: [{ measure: 'n', amount: Infinity }] }
		];
		for (const part of bad) {
			await expect(
				askAbout(t.ctx(), 'test', { ...application(1), ...part }, registry)
			).rejects.toMatchObject({ code: 'invalid' });
		}
	});

	it('finds nothing for a subject no program covers', async () => {
		expect(await ask(5, areaB)).toEqual([]);
	});

	it('writes nothing', async () => {
		const before = await t.db.select().from(occurrenceLine);
		await ask(5);
		expect(await t.db.select().from(occurrenceLine)).toEqual(before);
		expect(await chosen()).toEqual([]);
	});
});

/** Marks a line done straight in the table: marking it properly is another service's work. */
async function setDone(lineId: string, doneOn: string) {
	await t.db
		.update(occurrenceLine)
		.set({ state: 'done', doneOn })
		.where(eq(occurrenceLine.id, lineId));
}

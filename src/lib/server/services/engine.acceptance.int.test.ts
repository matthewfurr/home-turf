/** A year of one program through the real services, to show that the parts of the engine fit together. */
import { asc } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addDays, diffDays, type PlainDate } from '../../dates';
import type { Rule } from '../../engine/types';
import type { Ctx } from '../context';
import {
	event,
	findingChoice,
	logEntry,
	occurrence,
	occurrenceLine,
	programRun,
	task
} from '../db/schema';
import { modules, type LineChange } from '../engine/modules';
import { setupTestDb } from '../testing/db';
import { testModule } from '../testing/engine-module';
import { createArea } from './areas';
import { keep } from './choices';
import { listEvents } from './events';
import { markDone } from './lines';
import { listLog } from './log';
import { refreshMilestones } from './milestones';
import { addItem, addStep, createProgram, ensureSeason } from './programs';
import { storeRain } from './rain';
import { layOutAll, readRun } from './runs';
import { storeSoil } from './soil';
import { completeTask, getTask, listTasks } from './tasks';
import { saveYard } from './yard';

let t: Awaited<ReturnType<typeof setupTestDb>>;
let areaA: string;
let areaB: string;
/** What the module has been told of, in order. */
let changes: LineChange[];

const nitrogenLimit = () => ({ ruleKey: 'nitrogen:most', subject: areaA, max: 4 });

beforeAll(async () => {
	t = await setupTestDb();
	const start = at('2027-01-02');
	await saveYard(start, {
		name: 'Home',
		placeName: 'Columbia, South Carolina',
		latitude: 34.0,
		longitude: -81.03,
		timeZone: 'America/New_York',
		hardinessZone: '8b',
		lastSpringFrost: '03-20',
		firstFallFrost: '11-10'
	});
	areaA = (await createArea(start, { name: 'A', kind: 'lawn' })).id;
	areaB = (await createArea(start, { name: 'B', kind: 'lawn' })).id;

	const rules: Rule[] = [
		{
			key: 'nitrogen:most',
			reason: 'More than the grass can use in a year.',
			sourceUrl: 'https://example.com/limit',
			kind: 'limit',
			measure: 'n',
			subject: areaA,
			max: 4
		},
		{
			key: 'nitrogen:when',
			reason: 'The grass is not growing then.',
			sourceUrl: 'https://example.com/window',
			kind: 'window',
			tag: 'nitrogen',
			subject: areaA,
			from: '05-01',
			to: '08-15'
		}
	];
	const made = testModule({ rules, pairs: true });
	changes = made.changes;
	// An event or a task has no registry to pass on, so the module is registered for all of them.
	modules.test = made.registry.test;
});
afterAll(async () => {
	delete modules.test;
	await t?.drop();
});

/** The middle of a day in the yard. */
function at(day: PlainDate): Ctx {
	return t.ctx(undefined, new Date(`${day}T17:00:00Z`));
}

const daysFrom = (from: PlainDate, to: PlainDate) =>
	Array.from({ length: diffDays(from, to) + 1 }, (_, i) => addDays(from, i));

/** Stores soil of one temperature for each day from one to another, as the weather service would. */
const soil = (from: PlainDate, to: PlainDate, meanC: number) =>
	storeSoil(
		at(addDays(to, 1)),
		daysFrom(from, to).map((date) => ({ date, meanC, minC: meanC, maxC: meanC }))
	);

const rain = (from: PlainDate, to: PlainDate, totalMm: number) =>
	storeRain(
		at(addDays(to, 1)),
		daysFrom(from, to).map((date) => ({ date, totalMm }))
	);

/** Every row a layout could write. */
async function everyRow() {
	return {
		events: await t.db.select().from(event).orderBy(asc(event.id)),
		runs: await t.db.select().from(programRun).orderBy(asc(programRun.id)),
		occurrences: await t.db.select().from(occurrence).orderBy(asc(occurrence.id)),
		lines: await t.db.select().from(occurrenceLine).orderBy(asc(occurrenceLine.id)),
		tasks: await t.db.select().from(task).orderBy(asc(task.id)),
		choices: await t.db.select().from(findingChoice).orderBy(asc(findingChoice.id)),
		log: await t.db.select().from(logEntry).orderBy(asc(logEntry.sequence))
	};
}

// One test and not one for each part: every part starts from what the one before it left behind, so
// once one has failed the rest would say nothing.
it('walks a program through a year', async () => {
	// The program, made in the first days of a cold January.
	const start = at('2027-01-02');
	const { id: programId } = await createProgram(start, { module: 'test', name: 'Lawn' });
	const item = async (
		stepId: string,
		label: string,
		given: { subjects?: string[]; tags?: string[]; n?: number } = {}
	) => {
		const { subjects = [areaA], tags = [], n } = given;
		const adds = n === undefined ? [] : [{ measure: 'n', amount: n }];
		return (await addItem(start, stepId, { payload: { label, subjects, tags, adds } })).id;
	};
	const addOne = async (title: string, trigger: Parameters<typeof addStep>[2]['trigger']) =>
		(await addStep(start, programId, { title, trigger })).id;

	const spring = await addOne('Spring', {
		kind: 'milestone',
		measure: 'soil_temp',
		direction: 'rises',
		value: 12.8,
		beforeDays: 14,
		afterDays: 14,
		fallback: '03-01'
	});
	// It feeds a little as well, but is not tagged as nitrogen, so only the limit bears on it.
	const fert = await item(spring, 'Fert', { subjects: [areaA, areaB], n: 1.5 });
	const second = await addOne('Second', {
		kind: 'after',
		stepId: spring,
		itemId: fert,
		minDays: 28,
		maxDays: 42
	});
	await item(second, 'Second round');
	const frost = await addOne('Frost', {
		kind: 'event',
		series: 'last_spring_frost',
		edge: 'start',
		offsetDays: 7,
		beforeDays: 0,
		afterDays: 6
	});
	await item(frost, 'After the frost');
	const fall = await addOne('Fall', { kind: 'date', on: '09-15', windowDays: 14 });
	const nitrogen = await item(fall, 'Nitrogen', { tags: ['nitrogen'], n: 2 });
	const potash = await item(fall, 'Potash');
	const watering = await addOne('Watering', {
		kind: 'whenever',
		measure: 'rain',
		lookbackDays: 21,
		aggregate: 'sum',
		below: 2.5,
		windowDays: 5,
		restDays: 7
	});
	await item(watering, 'Water');

	const run = (day: PlainDate, season = 2027) => readRun(at(day), programId, season);
	const step = async (day: PlainDate, stepId: string, season = 2027) => {
		const found = (await run(day, season)).occurrences.filter((o) => o.stepId === stepId);
		expect(found).toHaveLength(1);
		return found[0];
	};
	const tasksOf = async (day: PlainDate, season = 2027) =>
		(await listTasks(at(day))).filter((found) => found.occurrence?.season === season);

	// 1. Both years are laid out, each step on its best case.
	await soil('2027-01-01', '2027-01-09', 8);
	await ensureSeason(at('2027-01-10'), 2027);
	await ensureSeason(at('2027-01-10'), 2028);
	await layOutAll(at('2027-01-10'));
	const milestones = (await listEvents(at('2027-01-10'), { from: '2027-01-01', to: '2028-12-31' }))
		.filter((found) => found.kind === 'milestone')
		.map(({ expectedStart, expectedBy, actualStart }) => [expectedStart, expectedBy, actualStart]);
	expect(milestones).toEqual([
		// Nine cold days rule out nothing as late as March, so the usual date stands.
		['2027-03-01', 'fallback', null],
		['2028-03-01', 'fallback', null]
	]);
	const firstTasks = await tasksOf('2027-01-10');
	expect(
		firstTasks.map(({ title, status, dueStart, dueEnd }) => [title, status, dueStart, dueEnd])
	).toEqual([
		['Test: Spring', 'todo', '2027-02-15', '2027-03-15'],
		['Test: Frost', 'todo', '2027-03-27', '2027-04-02'],
		['Test: Second', 'todo', '2027-03-29', '2027-04-12'],
		['Test: Fall', 'todo', '2027-09-15', '2027-09-28']
	]);
	const firstRun = await run('2027-01-10');
	expect(firstRun.occurrences.map((o) => [o.stepId, o.expectedOn, o.baselineExpectedOn])).toEqual([
		[spring, '2027-03-01', '2027-03-01'],
		[second, '2027-03-29', '2027-03-29'],
		[frost, '2027-03-27', '2027-03-27'],
		[fall, '2027-09-15', '2027-09-15']
		// And nothing for the watering step.
	]);
	expect(firstRun.undated).toEqual([]);
	expect((await step('2027-01-10', fall)).lines).toMatchObject([
		{
			itemId: nitrogen,
			leftOut: true,
			findings: [
				{
					ruleKey: 'nitrogen:when',
					effect: 'left_out',
					reason: 'The grass is not growing then.',
					figures: { on: '2027-09-15', from: '2027-05-01', to: '2027-08-15' },
					kept: false
				}
			]
		},
		// Nobody has said whether the two go together, which is an answer and holds nothing up.
		{
			itemId: potash,
			leftOut: false,
			findings: [{ ruleKey: 'together:unknown', effect: 'note', otherItemId: nitrogen }]
		}
	]);

	// 2. The soil warms early, and the first step moves with it.
	await soil('2027-01-10', '2027-02-19', 8);
	await soil('2027-02-20', '2027-02-22', 13);
	expect(await refreshMilestones(at('2027-02-23'), null)).toBe(1);
	expect(await step('2027-02-23', spring)).toMatchObject({
		expectedOn: '2027-02-20',
		baselineExpectedOn: '2027-03-01',
		basis: { movedDays: -9, from: { date: '2027-02-20', happened: true } }
	});
	const springTask = firstTasks[0].id;
	expect(await getTask(at('2027-02-23'), springTask)).toMatchObject({
		status: 'todo',
		dueStart: '2027-02-06',
		dueEnd: '2027-03-06'
	});

	// 3. The first step is done, and the one after it counts from the day it was.
	const march = at('2027-03-01');
	const { id: springId, lines: springLines } = await step('2027-03-01', spring);
	expect(changes).toEqual([]);
	await markDone(march, { occurrenceId: springId, itemId: fert });
	expect(await step('2027-03-01', spring)).toMatchObject({ state: 'done', closedOn: '2027-03-01' });
	expect(await step('2027-03-01', second)).toMatchObject({
		expectedOn: '2027-03-29',
		dueStart: '2027-03-29',
		dueEnd: '2027-04-12',
		basis: { from: { stepId: spring, itemId: fert, date: '2027-03-01', happened: true } }
	});
	const toldOf = [areaA, areaB].map((subject) => ({
		kind: 'done',
		lineId: springLines.find((line) => line.subject === subject)!.id,
		itemId: fert,
		subject,
		on: '2027-03-01'
	}));
	expect(changes).toMatchObject(toldOf);

	// 4. The second is done late, from its task.
	const secondTask = (await step('2027-04-20', second)).taskId!;
	await completeTask(at('2027-04-20'), secondTask);
	expect(await listLog(at('2027-04-20'), { taskId: secondTask })).toMatchObject([
		{ taskTitle: 'Test: Second', action: 'done', occurredOn: '2027-04-20' }
	]);
	expect(await step('2027-04-20', second)).toMatchObject({
		state: 'done',
		closedOn: '2027-04-20',
		lines: [{ state: 'done', doneOn: '2027-04-20' }]
	});
	expect(changes).toHaveLength(3);

	// 5. The household keeps the nitrogen that was left out.
	expect((await run('2027-05-01')).totals).toEqual([
		{ ...nitrogenLimit(), applied: 1.5, planned: 1.5 }
	]);
	await keep(at('2027-05-01'), programId, {
		itemId: nitrogen,
		ruleKey: 'nitrogen:when',
		subject: areaA
	});
	expect((await step('2027-05-01', fall)).lines[0]).toMatchObject({
		itemId: nitrogen,
		leftOut: false,
		findings: [{ ruleKey: 'nitrogen:when', kept: true }]
	});
	expect((await run('2027-05-01')).totals).toEqual([
		{ ...nitrogenLimit(), applied: 1.5, planned: 3.5 }
	]);

	// 6. Three weeks without rain ask for water, and rain takes the task away again.
	const isWatering = ({ title }: { title: string }) => title === 'Test: Watering';
	await rain('2027-05-20', '2027-06-09', 0);
	await layOutAll(at('2027-06-10'));
	expect((await tasksOf('2027-06-10')).filter(isWatering)).toMatchObject([
		{ status: 'todo', dueStart: '2027-06-10', dueEnd: '2027-06-14' }
	]);
	// Next year's run is not set off by this year's weather.
	expect((await tasksOf('2027-06-10', 2028)).filter(isWatering)).toEqual([]);
	// One more dry day leaves it as it was, so it is the rain that takes it away and not the next day.
	await rain('2027-06-10', '2027-06-10', 0);
	await layOutAll(at('2027-06-11'));
	expect((await tasksOf('2027-06-11')).filter(isWatering)).toMatchObject([
		{ status: 'todo', dueStart: '2027-06-10', dueEnd: '2027-06-14' }
	]);
	await rain('2027-06-10', '2027-06-10', 10);
	await layOutAll(at('2027-06-11'));
	expect((await tasksOf('2027-06-11')).filter(isWatering)).toEqual([]);
	expect((await run('2027-06-11')).occurrences.map((o) => o.stepId)).toEqual([
		spring,
		second,
		frost,
		fall
	]);

	// 7. Laying everything out again changes nothing.
	const before = await everyRow();
	await layOutAll(at('2027-06-11'));
	expect(await everyRow()).toEqual(before);
	await layOutAll(at('2027-06-11'));
	expect(await everyRow()).toEqual(before);

	// 8. Next year has its run. What goes down in January counts in that year, not in 2027, whichever
	// run it belongs to.
	const nextYear = await run('2027-06-11', 2028);
	expect(nextYear.occurrences.map((o) => [o.stepId, o.state, o.expectedOn])).toEqual([
		[spring, 'open', '2028-03-01'],
		[second, 'open', '2028-03-29'],
		[frost, 'open', '2028-03-27'],
		[fall, 'open', '2028-09-15']
	]);
	expect(nextYear.totals).toEqual([{ ...nitrogenLimit(), applied: 0, planned: 3.5 }]);

	// 2027's nitrogen, left until January, and the first step of 2028, done early.
	const { id: fallId } = await step('2028-01-10', fall);
	await markDone(at('2028-01-10'), { occurrenceId: fallId, itemId: nitrogen });
	const { id: nextSpringId } = await step('2028-01-15', spring, 2028);
	await markDone(at('2028-01-15'), { occurrenceId: nextSpringId, itemId: fert });
	// With January's 2 and 1.5 it would have come to 5, past the limit of 4.
	expect((await run('2028-01-15')).totals).toEqual([
		{ ...nitrogenLimit(), applied: 1.5, planned: 1.5 }
	]);
	// They count against 2028 instead, which leaves no room for its own nitrogen.
	expect((await run('2028-01-15', 2028)).totals).toEqual([
		{ ...nitrogenLimit(), applied: 3.5, planned: 3.5 }
	]);
	expect((await step('2028-01-15', fall, 2028)).lines[0]).toMatchObject({
		itemId: nitrogen,
		leftOut: true,
		findings: [
			{ ruleKey: 'nitrogen:most', figures: { wouldReach: 5.5, max: 4 }, kept: false },
			{ ruleKey: 'nitrogen:when', kept: true }
		]
	});
});

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, type PlainDate } from '../../dates';
import { event, rainReading, soilReading, task, yard } from '../db/schema';
import { measures, type MeasureRegistry } from '../engine/measures';
import { setupTestDb } from '../testing/db';
import {
	confirmEvent,
	deleteEvent,
	getEvent,
	listEvents,
	unconfirmEvent,
	updateEvent
} from './events';
import { ensureMilestone, refreshMilestones } from './milestones';
import { storeRain } from './rain';
import { storeSoil } from './soil';
import { createTask, getTask } from './tasks';
import { saveYard } from './yard';

const profile = {
	name: 'Home',
	placeName: 'Columbia, South Carolina',
	latitude: 34.0,
	longitude: -81.03,
	timeZone: 'America/New_York',
	hardinessZone: '8b',
	lastSpringFrost: '03-20',
	firstFallFrost: '11-10'
};
const watch = { measure: 'soil_temp', direction: 'rises', value: 12.8 } as const;

let t: Awaited<ReturnType<typeof setupTestDb>>;

beforeAll(async () => {
	t = await setupTestDb();
});
beforeEach(async () => {
	await t.db.delete(task);
	await t.db.delete(event);
	await t.db.delete(soilReading);
	await t.db.delete(rainReading);
	await t.db.delete(yard);
	await saveYard(t.ctx(), profile);
});
afterAll(async () => {
	await t?.drop();
});

/** Soil readings of one temperature for so many days from a day. */
const soil = (from: PlainDate, days: number, meanC = 13) =>
	storeSoil(
		t.ctx(),
		Array.from({ length: days }, (_, i) => ({
			date: addDays(from, i),
			meanC,
			minC: meanC,
			maxC: meanC
		}))
	);

/** A forecast that shows the same, from today (15 March) on. */
const forecast = (from: PlainDate, days: number, meanC = 13) =>
	Array.from({ length: days }, (_, i) => ({
		date: addDays(from, i),
		meanC,
		minC: meanC,
		maxC: meanC
	}));

const make = async (fallback = '03-01', year = 2027) =>
	(await ensureMilestone(t.ctx(), watch, year, fallback)).id;

const follower = (eventId: string) =>
	createTask(t.ctx(), {
		title: 'Put down pre-emergent',
		anchor: { eventId, edge: 'start', offsetDays: 0, windowDays: 7 }
	});

/** Readings that confirm it: 12 to 14 March, the three days before today. */
const threeWarmDays = () => soil('2027-03-12', 3);

describe('ensureMilestone', () => {
	it('makes one event a year, titled in Fahrenheit', async () => {
		const a = await ensureMilestone(t.ctx(), watch, 2027, '03-01');
		const b = await ensureMilestone(t.ctx(), watch, 2027, '03-01');
		expect(b.id).toBe(a.id);
		expect(a).toMatchObject({
			kind: 'milestone',
			title: 'Soil warms to 55°F',
			series: 'milestone:soil_temp:rises:12.8',
			watch,
			subjectType: 'yard',
			expectedStart: '2027-03-01',
			expectedEnd: '2027-03-01',
			expectedBy: 'fallback',
			actualStart: null
		});
		expect((await ensureMilestone(t.ctx(), watch, 2028, '03-01')).id).not.toBe(a.id);
	});

	it('expects it when it usually happened, from the past years stored', async () => {
		for (const day of ['2024-03-02', '2025-03-08', '2026-03-20']) await soil(day, 3);
		const made = await ensureMilestone(t.ctx(), watch, 2027, '02-01');
		// Today's readings and before show nothing, so no day of theirs is expected.
		expect(made).toMatchObject({ expectedStart: '2027-03-08', expectedBy: 'history' });
	});

	it('asks for a usual date when it has nothing to go on', async () => {
		await expect(ensureMilestone(t.ctx(), watch, 2027)).rejects.toMatchObject({
			code: 'invalid',
			fields: { fallback: 'Home Turf has no past readings for this yet. Give a usual date.' }
		});
		expect(await t.db.$count(event)).toBe(4); // Only the frost dates of this year and next.
	});

	it('titles a falling soil temperature and rain', async () => {
		const titles = [];
		for (const other of [
			{ measure: 'soil_temp', direction: 'falls', value: 21.1 },
			{ measure: 'rain', direction: 'rises', value: 12.7 },
			{ measure: 'rain', direction: 'falls', value: 12.7 }
		] as const) {
			titles.push((await ensureMilestone(t.ctx(), other, 2027, '09-01')).title);
		}
		expect(titles).toEqual(['Soil cools to 70°F', 'Rain reaches 0.5 in', 'Rain falls to 0.5 in']);
	});
});

describe('refreshMilestones', () => {
	it('confirms it from three days of readings, and moves a task that follows it', async () => {
		const id = await make();
		const { id: taskId } = await follower(id);
		await threeWarmDays();
		expect(await refreshMilestones(t.ctx(), [])).toBe(1);
		expect(await getEvent(t.ctx(), id)).toMatchObject({
			actualStart: '2027-03-12',
			actualEnd: '2027-03-12',
			actualBy: 'engine'
		});
		expect((await getTask(t.ctx(), taskId)).dueStart).toBe('2027-03-12');
	});

	it('does not count today, whose readings are not all in', async () => {
		const id = await make();
		await soil('2027-03-13', 3);
		await refreshMilestones(t.ctx(), []);
		expect((await getEvent(t.ctx(), id)).actualStart).toBeNull();
	});

	it('confirms a rain milestone from the rain', async () => {
		const rain = { measure: 'rain', direction: 'rises', value: 12.7 } as const;
		const { id } = await ensureMilestone(t.ctx(), rain, 2027, '04-01');
		await storeRain(
			t.ctx(),
			['2027-03-10', '2027-03-11', '2027-03-12'].map((date) => ({ date, totalMm: 20 }))
		);
		expect(await refreshMilestones(t.ctx(), [])).toBe(1);
		expect((await getEvent(t.ctx(), id)).actualStart).toBe('2027-03-10');
	});

	it('expects the day the forecast shows, and moves a task that follows it', async () => {
		const id = await make('04-01');
		const { id: taskId } = await follower(id);
		await soil('2027-03-08', 7, 10);
		const coming = [...forecast('2027-03-15', 3, 10), ...forecast('2027-03-18', 5)];
		expect(await refreshMilestones(t.ctx(), coming)).toBe(1);
		expect(await getEvent(t.ctx(), id)).toMatchObject({
			expectedStart: '2027-03-18',
			expectedEnd: '2027-03-18',
			expectedBy: 'forecast',
			actualStart: null
		});
		expect((await getTask(t.ctx(), taskId)).dueStart).toBe('2027-03-18');
	});

	it('moves a usual date on past the days the forecast has ruled out', async () => {
		const id = await make('03-01');
		await soil('2027-03-08', 7, 10);
		await refreshMilestones(t.ctx(), forecast('2027-03-15', 16, 10));
		expect(await getEvent(t.ctx(), id)).toMatchObject({
			expectedStart: '2027-03-31',
			expectedBy: 'fallback'
		});
	});

	it("keeps next year's too", async () => {
		await make('03-01');
		const id = await make('03-01', 2028);
		for (const day of ['2024-04-02', '2025-04-02', '2026-04-02']) await soil(day, 3);
		await soil('2027-03-08', 7, 10);
		expect(await refreshMilestones(t.ctx(), [])).toBe(2);
		expect(await getEvent(t.ctx(), id)).toMatchObject({
			expectedStart: '2028-04-02',
			expectedBy: 'history'
		});
	});

	it('leaves alone a milestone someone confirmed by hand, and takes it back when they undo that', async () => {
		const id = await make();
		await threeWarmDays();
		await confirmEvent(t.ctx(), id, { edge: 'both', date: '2027-03-05' });
		expect(await refreshMilestones(t.ctx(), [])).toBe(0);
		expect(await getEvent(t.ctx(), id)).toMatchObject({
			actualStart: '2027-03-05',
			actualBy: 'hand'
		});
		await unconfirmEvent(t.ctx(), id, { edge: 'both' });
		await refreshMilestones(t.ctx(), []);
		expect(await getEvent(t.ctx(), id)).toMatchObject({
			actualStart: '2027-03-12',
			actualBy: 'engine'
		});
	});

	it('keeps the expected date when the readings have stopped', async () => {
		const id = await make('03-01');
		await soil('2027-03-01', 5, 10); // The newest is 5 March, ten days ago.
		expect(await refreshMilestones(t.ctx(), [])).toBe(0);
		expect((await getEvent(t.ctx(), id)).expectedStart).toBe('2027-03-01');
		// Three days old is still fresh.
		await soil('2027-03-12', 1, 10);
		expect(await refreshMilestones(t.ctx(), [])).toBe(1);
		expect((await getEvent(t.ctx(), id)).expectedStart).toBe('2027-03-13');
	});

	it('changes nothing the second time', async () => {
		await make();
		await make('03-01', 2028);
		await threeWarmDays();
		await refreshMilestones(t.ctx(), []);
		expect(await refreshMilestones(t.ctx(), [])).toBe(0);
	});

	it('asks the measures it is given, and passes over one it does not know', async () => {
		const id = await make();
		await threeWarmDays();
		const none: MeasureRegistry = {};
		expect(await refreshMilestones(t.ctx(), [], none)).toBe(0);
		expect((await getEvent(t.ctx(), id)).actualStart).toBeNull();
		expect(await refreshMilestones(t.ctx(), [], measures)).toBe(1);
	});
});

describe('a milestone and the yard', () => {
	/** Confirms one from the readings, with a task that follows it. */
	async function confirmed() {
		const id = await make();
		const { id: taskId } = await follower(id);
		await threeWarmDays();
		await refreshMilestones(t.ctx(), []);
		return { id, taskId };
	}

	it('forgets what it confirmed when the yard moves', async () => {
		const { id, taskId } = await confirmed();
		await saveYard(t.ctx(), { ...profile, latitude: 35 });
		expect(await getEvent(t.ctx(), id)).toMatchObject({
			actualStart: null,
			actualEnd: null,
			actualBy: null
		});
		expect((await getTask(t.ctx(), taskId)).dueStart).toBe('2027-03-01');
	});

	it('keeps what it confirmed when the yard has not moved', async () => {
		const { id } = await confirmed();
		await saveYard(t.ctx(), { ...profile, name: 'Our place' });
		expect((await getEvent(t.ctx(), id)).actualStart).toBe('2027-03-12');
	});

	it('keeps what was confirmed by hand when the yard moves', async () => {
		const id = await make();
		await confirmEvent(t.ctx(), id, { edge: 'both', date: '2027-03-05' });
		await saveYard(t.ctx(), { ...profile, latitude: 35 });
		expect((await getEvent(t.ctx(), id)).actualStart).toBe('2027-03-05');
	});

	it('refuses to retitle or delete one', async () => {
		const id = await make();
		await expect(updateEvent(t.ctx(), id, { title: 'Mine' })).rejects.toMatchObject({
			code: 'invalid'
		});
		await expect(deleteEvent(t.ctx(), id)).rejects.toMatchObject({ code: 'invalid' });
		expect(await listEvents(t.ctx(), { from: '2027-03-01', to: '2027-03-01' })).toHaveLength(1);
	});
});

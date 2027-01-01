import { afterAll, beforeAll, expect, test } from 'vitest';
import { pageQuery } from '../../schemas/page';
import { soilReading } from '../db/schema';
import { setupTestDb } from '../testing/db';
import { createEvent, listEvents } from './events';
import { listLog } from './log';
import { listSoil } from './soil';
import { completeTask, createTask, listTasks } from './tasks';

let t: Awaited<ReturnType<typeof setupTestDb>>;
const days = ['2027-03-01', '2027-03-02', '2027-03-03'];
const range = { from: days[0], to: days[2] };

beforeAll(async () => {
	t = await setupTestDb();
	for (const day of days) {
		const task = await createTask(t.ctx(), { title: day, dueStart: day, dueEnd: day });
		await completeTask(t.ctx(), task.id, { on: day });
		await createEvent(t.ctx(), { title: day, expectedStart: day, expectedEnd: day });
		await t.db.insert(soilReading).values({
			date: day,
			depthCm: 6,
			source: 'open-meteo',
			meanC: 10,
			minC: 9,
			maxC: 11,
			fetchedAt: t.ctx().now
		});
	}
});
afterAll(() => t.drop());

type Slice = { limit?: number; offset?: number };

test.each([
	['tasks', async (s: Slice) => (await listTasks(t.ctx(), s)).map((row) => row.title)],
	[
		'events',
		async (s: Slice) => (await listEvents(t.ctx(), { ...range, ...s })).map((r) => r.title)
	],
	['log entries', async (s: Slice) => (await listLog(t.ctx(), s)).map((row) => row.taskTitle)],
	[
		'soil readings',
		async (s: Slice) => (await listSoil(t.ctx(), { ...range, ...s })).map((r) => r.date)
	]
])('%s are listed whole, or the part asked for', async (_name, list) => {
	expect(await list({})).toEqual(days);
	expect(await list({ limit: 2 })).toEqual(days.slice(0, 2));
	expect(await list({ limit: 2, offset: 2 })).toEqual(days.slice(2));
	await expect(list({ limit: 0 })).rejects.toMatchObject({ code: 'invalid' });
});

test('an API list is always bounded', () => {
	expect(pageQuery.parse({})).toEqual({ limit: 200, offset: 0 });
	expect(pageQuery.parse({ limit: '1000', offset: '5' })).toEqual({ limit: 1000, offset: 5 });
	for (const bad of [{ limit: '0' }, { limit: '1001' }, { limit: '' }, { offset: '1e3' }]) {
		expect(pageQuery.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
	}
});

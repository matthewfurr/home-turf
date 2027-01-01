import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { area, event, logEntry, task, yard } from '../db/schema';
import { setupTestDb } from '../testing/db';
import { createArea, type Area } from './areas';
import { confirmEvent, createEvent } from './events';
import { completeTask, createTask, reopenTask, skipTask } from './tasks';
import { weekView } from './week';
import { saveYard } from './yard';

let t: Awaited<ReturnType<typeof setupTestDb>>;
let bed: Area;

// Already March in UTC, still 28 February in the yard.
const now = new Date('2027-03-01T03:30:00Z');
const ctx = (at = now) => t.ctx(undefined, at);

beforeAll(async () => {
	t = await setupTestDb();
});
beforeEach(async () => {
	await t.db.delete(logEntry);
	await t.db.delete(task);
	await t.db.delete(event);
	await t.db.delete(area);
	await t.db.delete(yard);
	await saveYard(ctx(), {
		name: 'Home',
		placeName: 'Columbia, South Carolina',
		latitude: 34.0,
		longitude: -81.03,
		timeZone: 'America/New_York',
		hardinessZone: '8b',
		lastSpringFrost: '05-20',
		firstFallFrost: '11-10'
	});
	bed = await createArea(ctx(), { name: 'Front bed', kind: 'bed' });
});
afterAll(async () => {
	await t?.drop();
});

function add(title: string, dueStart: string, dueEnd = dueStart, areaId?: string) {
	return createTask(ctx(), { title, dueStart, dueEnd, areaId });
}

function addEvent(title: string, expectedStart: string, expectedEnd = expectedStart) {
	return createEvent(ctx(), { title, expectedStart, expectedEnd });
}

const titles = (rows: { title: string }[]) => rows.map((row) => row.title);

test("sorts tasks around the yard's own date", async () => {
	await add('E', '2027-03-15');
	await add('D', '2027-03-14');
	await add('C', '2027-03-01');
	await add('B', '2027-02-28');
	await add('A', '2027-02-20', '2027-02-22');
	const f = await add('F', '2027-02-25');
	await completeTask(ctx(), f.id, { on: '2027-02-25' });

	const v = await weekView(ctx());
	expect(v.today).toBe('2027-02-28');
	expect(titles(v.dueNow)).toEqual(['A', 'B']);
	expect(titles(v.comingUp)).toEqual(['C', 'D']);
	expect(titles(v.recent)).toEqual(['F']);
});

test('recent is what was done or skipped in the last 14 days, newest first', async () => {
	const done = async (title: string, on: string) =>
		completeTask(ctx(), (await add(title, '2027-02-01')).id, { on });
	await done('Day 14', '2027-02-14');
	await done('Day 15', '2027-02-13');
	await done('Yesterday', '2027-02-27');
	await skipTask(ctx(), (await add('Skipped today', '2027-02-28')).id);
	await skipTask(
		ctx(new Date('2027-02-10T17:00:00Z')),
		(await add('Skipped long ago', '2027-02-10')).id
	);
	await skipTask(
		ctx(new Date('2027-02-20T17:00:00Z')),
		(await add('Skipped last week', '2027-02-10')).id
	);

	const { recent } = await weekView(ctx());
	expect(titles(recent)).toEqual(['Skipped today', 'Yesterday', 'Skipped last week', 'Day 14']);
});

test('a task that was reopened counts once, by how it stands now', async () => {
	const twice = await add('Twice', '2027-02-28');
	await skipTask(ctx(), twice.id);
	await reopenTask(ctx(), twice.id);
	await completeTask(ctx(), twice.id);
	const open = await add('Open again', '2027-02-28');
	await completeTask(ctx(), open.id);
	await reopenTask(ctx(), open.id);
	// Done this week, but then set right: it was done in January.
	const corrected = await add('Corrected', '2027-02-28');
	await completeTask(ctx(), corrected.id);
	await reopenTask(ctx(), corrected.id);
	await completeTask(ctx(), corrected.id, { on: '2027-01-05' });

	const { recent, dueNow } = await weekView(ctx());
	expect(recent.map(({ title, status }) => [title, status])).toEqual([['Twice', 'done']]);
	expect(titles(dueNow)).toEqual(['Open again']);
});

test('events are the ones within a week of today, confirmed or not, by when they start', async () => {
	await addEvent('Ended day 7', '2027-02-01', '2027-02-21');
	await addEvent('Ended day 8', '2027-02-01', '2027-02-20');
	const over = await addEvent('Confirmed over long ago', '2027-02-10', '2027-03-20');
	await confirmEvent(ctx(), over.id, { edge: 'both', date: '2027-02-20' });
	await addEvent('Starts day 7', '2027-03-07', '2027-04-01');
	await addEvent('Starts day 8', '2027-03-08');
	const half = await addEvent('Half confirmed', '2027-02-10', '2027-03-20');
	await confirmEvent(ctx(), half.id, { edge: 'start', date: '2027-02-12' });
	const whole = await addEvent('Confirmed', '2027-02-27');
	await confirmEvent(ctx(), whole.id, { edge: 'both' });
	// Expected in May, happened yesterday: the date that counts is the confirmed one.
	const early = await addEvent('Early', '2027-05-01', '2027-05-20');
	await confirmEvent(ctx(), early.id, { edge: 'start', date: '2027-02-27' });

	const { events } = await weekView(ctx());
	expect(titles(events)).toEqual([
		'Ended day 7',
		'Half confirmed',
		'Early',
		'Confirmed',
		'Starts day 7'
	]);
});

test('an area narrows the tasks, and the events to its own and the whole yard’s', async () => {
	const lawn = await createArea(ctx(), { name: 'Back lawn', kind: 'lawn' });
	await add('Bed now', '2027-02-28', undefined, bed.id);
	await add('Lawn now', '2027-02-28', undefined, lawn.id);
	await add('Yard now', '2027-02-28');
	await add('Bed soon', '2027-03-02', undefined, bed.id);
	await add('Lawn soon', '2027-03-02', undefined, lawn.id);
	for (const [title, areaId] of [
		['Bed done', bed.id],
		['Lawn done', lawn.id]
	]) {
		await completeTask(ctx(), (await add(title, '2027-02-28', undefined, areaId)).id);
	}
	await addEvent('Yard event', '2027-02-28');
	for (const { id, name } of [bed, lawn]) {
		await createEvent(ctx(), {
			title: `${name} event`,
			subjectType: 'area',
			subjectId: id,
			expectedStart: '2027-03-01',
			expectedEnd: '2027-03-01'
		});
	}

	const v = await weekView(ctx(), { areaId: bed.id });
	expect(titles(v.dueNow)).toEqual(['Bed now']);
	expect(titles(v.comingUp)).toEqual(['Bed soon']);
	expect(titles(v.recent)).toEqual(['Bed done']);
	expect(titles(v.events)).toEqual(['Yard event', 'Front bed event']);
});

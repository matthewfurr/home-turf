import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, test } from 'vitest';
import type { Anchor } from '../../tasks/anchor';
import type { Actor } from '../context';
import { area, event, logEntry, task, yard } from '../db/schema';
import { setupTestDb } from '../testing/db';
import { archiveArea, createArea } from './areas';
import {
	confirmEvent,
	createEvent,
	deleteEvent,
	ensureYardEvents,
	getEvent,
	listEvents,
	updateEvent,
	type YardEvent
} from './events';
import { listLog } from './log';
import {
	completeTask,
	countAnchoredTasks,
	createTask,
	deleteTask,
	getTask,
	listTasks,
	recomputeAnchoredTasks,
	reopenTask,
	rescheduleTask,
	skipTask,
	updateTask,
	type TaskInput
} from './tasks';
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

const member: Actor = { type: 'user', id: 'member', name: 'Jo', role: 'member' };
const key: Actor = { type: 'api_key', id: 'k1', name: 'Home Assistant' };

const mow = { title: 'Mow', dueStart: '2027-03-15', dueEnd: '2027-03-15' };

let t: Awaited<ReturnType<typeof setupTestDb>>;
let bloom: YardEvent;

beforeAll(async () => {
	t = await setupTestDb();
});
beforeEach(async () => {
	await t.db.delete(logEntry);
	await t.db.delete(task);
	await t.db.delete(event);
	await t.db.delete(area);
	await t.db.delete(yard);
	bloom = await createEvent(t.ctx(), {
		title: 'Camellia bloom',
		expectedStart: '2027-01-10',
		expectedEnd: '2027-04-10'
	});
});
afterAll(async () => {
	await t?.drop();
});

/** The owner's example: trimming, due in the three weeks after the bloom ends. */
function trimCamellia(anchor: Partial<Anchor> = {}) {
	return createTask(t.ctx(), {
		title: 'Trim the camellia',
		anchor: { eventId: bloom.id, edge: 'end', offsetDays: 0, windowDays: 21, ...anchor }
	});
}

async function due(id: string) {
	const { dueStart, dueEnd } = await getTask(t.ctx(), id);
	return [dueStart, dueEnd];
}

async function actions(taskId: string) {
	return (await listLog(t.ctx(), { taskId })).map((entry) => entry.action);
}

describe('anchored tasks', () => {
	it("take their window from the event's edge", async () => {
		const trim = await trimCamellia();
		expect([trim.dueStart, trim.dueEnd]).toEqual(['2027-04-10', '2027-04-30']);
		expect(trim).toEqual({
			id: trim.id,
			title: 'Trim the camellia',
			notes: '',
			areaId: null,
			dueStart: '2027-04-10',
			dueEnd: '2027-04-30',
			status: 'todo',
			origin: 'manual',
			sourceUrl: null,
			anchor: { eventId: bloom.id, edge: 'end', offsetDays: 0, windowDays: 21 },
			pinned: false,
			completedOn: null,
			occurrence: null
		});
		expect(await getTask(t.ctx(), trim.id)).toEqual(trim);
	});

	it('have a week when no window is given', async () => {
		const anchor = { eventId: bloom.id, edge: 'start' as const, offsetDays: 3 };
		const one = await createTask(t.ctx(), { title: 'Look', anchor });
		expect([one.dueStart, one.dueEnd]).toEqual(['2027-01-13', '2027-01-19']);
		expect(one.anchor?.windowDays).toBe(7);
	});

	test('confirming the event moves the task', async () => {
		const trim = await trimCamellia();
		await confirmEvent(t.ctx(), bloom.id, { edge: 'end', date: '2027-04-02' });
		expect(await due(trim.id)).toEqual(['2027-04-02', '2027-04-22']);
	});

	test('clearing the confirmation moves it back', async () => {
		const trim = await trimCamellia();
		await confirmEvent(t.ctx(), bloom.id, { edge: 'end', date: '2027-04-02' });
		await updateEvent(t.ctx(), bloom.id, { actualEnd: null });
		expect(await due(trim.id)).toEqual(['2027-04-10', '2027-04-30']);
	});

	test('editing the expected and actual dates moves it', async () => {
		const trim = await trimCamellia();
		const early = await trimCamellia({ edge: 'start', offsetDays: -14, windowDays: 1 });
		await updateEvent(t.ctx(), bloom.id, { expectedEnd: '2027-04-20' });
		expect(await due(trim.id)).toEqual(['2027-04-20', '2027-05-10']);
		await updateEvent(t.ctx(), bloom.id, { expectedStart: '2027-02-01' });
		expect(await due(early.id)).toEqual(['2027-01-18', '2027-01-18']);
		await updateEvent(t.ctx(), bloom.id, { actualStart: '2027-02-15', actualEnd: '2027-04-05' });
		expect(await due(early.id)).toEqual(['2027-02-01', '2027-02-01']);
		expect(await due(trim.id)).toEqual(['2027-04-05', '2027-04-25']);
	});

	test('a change to the yard profile moves tasks on a frost event', async () => {
		await saveYard(t.ctx(), profile);
		const events = await listEvents(t.ctx(), { from: '2027-03-20', to: '2027-03-20' });
		const spring = events.find((e) => e.kind === 'last_spring_frost')!;
		const feed = await createTask(t.ctx(), {
			title: 'Feed',
			anchor: { eventId: spring.id, edge: 'start', offsetDays: 14, windowDays: 7 }
		});
		expect(await due(feed.id)).toEqual(['2027-04-03', '2027-04-09']);
		await saveYard(t.ctx(), { ...profile, lastSpringFrost: '03-10' });
		expect(await due(feed.id)).toEqual(['2027-03-24', '2027-03-30']);
	});

	test('a hand-rescheduled task stays put', async () => {
		const trim = await trimCamellia();
		const moved = await rescheduleTask(t.ctx(), trim.id, {
			dueStart: '2027-04-20',
			dueEnd: '2027-04-25'
		});
		expect(moved).toEqual({
			...trim,
			dueStart: '2027-04-20',
			dueEnd: '2027-04-25',
			pinned: true
		});
		await confirmEvent(t.ctx(), bloom.id, { edge: 'end', date: '2027-04-05' });
		const after = await getTask(t.ctx(), trim.id);
		expect([after.dueStart, after.pinned]).toEqual(['2027-04-20', true]);
		expect(after.anchor?.eventId).toBe(bloom.id);
	});

	test('done and skipped tasks do not move', async () => {
		const done = await trimCamellia();
		const skipped = await trimCamellia();
		await completeTask(t.ctx(), done.id);
		await skipTask(t.ctx(), skipped.id);
		await confirmEvent(t.ctx(), bloom.id, { edge: 'end', date: '2027-04-02' });
		expect(await due(done.id)).toEqual(['2027-04-10', '2027-04-30']);
		expect(await due(skipped.id)).toEqual(['2027-04-10', '2027-04-30']);
	});

	test('reopening catches up with an event that moved meanwhile, unless pinned', async () => {
		const trim = await trimCamellia();
		const pinned = await trimCamellia();
		await rescheduleTask(t.ctx(), pinned.id, { dueStart: '2027-04-20', dueEnd: '2027-04-25' });
		await completeTask(t.ctx(), trim.id);
		await completeTask(t.ctx(), pinned.id);
		await confirmEvent(t.ctx(), bloom.id, { edge: 'end', date: '2027-04-02' });
		const reopened = await reopenTask(t.ctx(), trim.id);
		expect([reopened.dueStart, reopened.dueEnd]).toEqual(['2027-04-02', '2027-04-22']);
		await reopenTask(t.ctx(), pinned.id);
		expect(await due(pinned.id)).toEqual(['2027-04-20', '2027-04-25']);
	});

	test('reopening a task whose event is being deleted leaves it on its dates', async () => {
		const trim = await trimCamellia();
		await completeTask(t.ctx(), trim.id);
		const reopened = await t.db.transaction(async (tx) => {
			await deleteEvent({ ...t.ctx(), db: tx }, bloom.id);
			// It reads the anchor as it was, then waits on the event until the delete commits.
			const pending = reopenTask(t.ctx(), trim.id);
			pending.catch(() => {});
			await expect
				.poll(async () => {
					const waiting = await t.db.execute(sql`
						select 1 from pg_stat_activity
						where datname = current_database() and wait_event_type = 'Lock'`);
					return waiting.length;
				})
				.toBe(1);
			return { pending };
		});
		expect(await reopened.pending).toEqual({ ...trim, anchor: null });
		expect(await actions(trim.id)).toEqual(['done', 'reopened']);
	});

	it('are counted when they move', async () => {
		await trimCamellia();
		await trimCamellia();
		expect(await recomputeAnchoredTasks(t.ctx(), bloom.id)).toBe(0);
		await t.db.update(event).set({ actualEnd: '2027-04-02' }).where(eq(event.id, bloom.id));
		expect(await recomputeAnchoredTasks(t.ctx(), bloom.id)).toBe(2);
	});

	test('deleting the event keeps the task on its dates, unanchored', async () => {
		const trim = await trimCamellia();
		await deleteEvent(t.ctx(), bloom.id);
		expect(await getTask(t.ctx(), trim.id)).toEqual({ ...trim, anchor: null });
		await expect(getEvent(t.ctx(), bloom.id)).rejects.toMatchObject({ code: 'not_found' });
	});

	test('are counted for their event, whatever their status', async () => {
		expect(await countAnchoredTasks(t.ctx(), bloom.id)).toBe(0);
		await trimCamellia();
		await completeTask(t.ctx(), (await trimCamellia()).id);
		await createTask(t.ctx(), mow);
		expect(await countAnchoredTasks(t.ctx(), bloom.id)).toBe(2);
		await deleteEvent(t.ctx(), bloom.id);
		expect(await countAnchoredTasks(t.ctx(), bloom.id)).toBe(0);
	});

	describe('when a task cannot be moved', () => {
		beforeAll(async () => {
			await t.db.execute(sql`
				create function refuse_task_change() returns trigger language plpgsql
				as $$ begin raise exception 'refused'; end $$`);
		});
		beforeEach(async () => {
			await t.db.execute(sql`drop trigger if exists refuse on task`);
		});
		afterAll(async () => {
			await t.db.execute(sql`drop function refuse_task_change cascade`);
		});
		const refuse = () =>
			t.db.execute(sql`
				create trigger refuse before update on task
				for each row execute function refuse_task_change()`);

		test('the event keeps its dates', async () => {
			await trimCamellia();
			await refuse();
			await expect(
				confirmEvent(t.ctx(), bloom.id, { edge: 'end', date: '2027-04-02' })
			).rejects.toThrow();
			expect((await getEvent(t.ctx(), bloom.id)).actualEnd).toBeNull();
		});

		test('so does a frost event moved on its own', async () => {
			await saveYard(t.ctx(), profile);
			const range = { from: '2027-03-20', to: '2027-03-20' };
			const events = await listEvents(t.ctx(), range);
			const spring = events.find((e) => e.kind === 'last_spring_frost')!;
			await createTask(t.ctx(), {
				title: 'Feed',
				anchor: { eventId: spring.id, edge: 'start', offsetDays: 0, windowDays: 7 }
			});
			await t.db.update(yard).set({ lastSpringFrost: '03-10' });
			await refuse();
			await expect(ensureYardEvents(t.ctx(), 2027)).rejects.toThrow();
			expect((await getEvent(t.ctx(), spring.id)).expectedStart).toBe('2027-03-20');
		});
	});
});

describe('completing, skipping and reopening', () => {
	test('completing writes a log entry under the actor', async () => {
		const one = await createTask(t.ctx(), mow);
		const done = await completeTask(t.ctx(key), one.id);
		expect([done.status, done.completedOn]).toEqual(['done', '2027-03-15']);
		expect(await listLog(t.ctx(), { taskId: one.id })).toMatchObject([
			{
				taskId: one.id,
				taskTitle: 'Mow',
				action: 'done',
				actorType: 'api_key',
				actorId: 'k1',
				actorName: 'Home Assistant',
				occurredOn: '2027-03-15',
				details: {},
				createdAt: new Date('2027-03-15T16:00:00Z')
			}
		]);
	});

	it('takes the day it was done and details', async () => {
		const one = await createTask(t.ctx(), mow);
		const done = await completeTask(t.ctx(), one.id, {
			on: '2027-03-12',
			details: { height: 2.5 }
		});
		expect(done.completedOn).toBe('2027-03-12');
		expect(await listLog(t.ctx())).toMatchObject([
			{ occurredOn: '2027-03-12', details: { height: 2.5 } }
		]);
	});

	it("goes by the yard's today, and refuses a later day", async () => {
		await saveYard(t.ctx(), profile);
		const one = await createTask(t.ctx(), mow);
		// Already 16 March in UTC.
		const late = new Date('2027-03-16T02:00:00Z');
		await expect(
			completeTask(t.ctx(undefined, late), one.id, { on: '2027-03-16' })
		).rejects.toMatchObject({ code: 'invalid' });
		await expect(completeTask(t.ctx(), one.id, { on: '2027-02-30' })).rejects.toMatchObject({
			code: 'invalid'
		});
		expect(await listLog(t.ctx())).toEqual([]);
		expect((await completeTask(t.ctx(undefined, late), one.id)).completedOn).toBe('2027-03-15');
	});

	test('reopen returns a task to todo and logs it', async () => {
		const one = await createTask(t.ctx(), mow);
		await completeTask(t.ctx(), one.id);
		const reopened = await reopenTask(t.ctx(member), one.id);
		expect([reopened.status, reopened.completedOn]).toEqual(['todo', null]);
		expect(await actions(one.id)).toEqual(['done', 'reopened']);
	});

	it('logs a skip, which can be reopened', async () => {
		const one = await createTask(t.ctx(), mow);
		const skipped = await skipTask(t.ctx({ type: 'system' }), one.id);
		expect([skipped.status, skipped.completedOn]).toEqual(['skipped', null]);
		expect((await reopenTask(t.ctx(), one.id)).status).toBe('todo');
		expect(await listLog(t.ctx(), { taskId: one.id })).toMatchObject([
			{ action: 'skipped', actorType: 'system', actorId: null, occurredOn: '2027-03-15' },
			{ action: 'reopened', actorType: 'user', actorId: 'test-owner', actorName: 'Test Owner' }
		]);
	});

	it('refuses a change the status does not allow', async () => {
		const one = await createTask(t.ctx(), mow);
		await expect(reopenTask(t.ctx(), one.id)).rejects.toMatchObject({ code: 'conflict' });
		await completeTask(t.ctx(), one.id);
		await expect(completeTask(t.ctx(), one.id)).rejects.toMatchObject({ code: 'conflict' });
		await expect(skipTask(t.ctx(), one.id)).rejects.toMatchObject({ code: 'conflict' });
		expect(await actions(one.id)).toEqual(['done']);
	});

	it('completes once when asked twice at once', async () => {
		const one = await createTask(t.ctx(), mow);
		const results = await Promise.allSettled([
			completeTask(t.ctx(), one.id),
			completeTask(t.ctx(), one.id)
		]);
		expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
		expect(await actions(one.id)).toEqual(['done']);
	});

	it.each(['done', 'skipped'] as const)('will not reschedule a %s task', async (status) => {
		const trim = await trimCamellia();
		await (status === 'done' ? completeTask : skipTask)(t.ctx(), trim.id);
		const window = { dueStart: '2027-04-20', dueEnd: '2027-04-25' };
		await expect(rescheduleTask(t.ctx(), trim.id, window)).rejects.toMatchObject({
			code: 'conflict'
		});
		const completedOn = status === 'done' ? '2027-03-15' : null;
		expect(await getTask(t.ctx(), trim.id)).toEqual({ ...trim, status, completedOn });
	});

	it('keeps the log, with the title of the time, when a task is renamed or deleted', async () => {
		const one = await createTask(t.ctx(), mow);
		await completeTask(t.ctx(), one.id);
		await updateTask(t.ctx(), one.id, { title: 'Mow the back' });
		await deleteTask(t.ctx(member), one.id);
		await expect(getTask(t.ctx(), one.id)).rejects.toMatchObject({ code: 'not_found' });
		expect(await listLog(t.ctx())).toMatchObject([{ taskId: null, taskTitle: 'Mow' }]);
	});

	it('filters the log by the day it happened', async () => {
		const one = await createTask(t.ctx(), mow);
		const two = await createTask(t.ctx(), { ...mow, title: 'Edge' });
		await completeTask(t.ctx(), one.id, { on: '2027-03-01' });
		await completeTask(t.ctx(), two.id, { on: '2027-03-10' });
		const titles = async (f: { from?: string; to?: string }) =>
			(await listLog(t.ctx(), f)).map((entry) => entry.taskTitle);
		expect(await titles({ from: '2027-03-01', to: '2027-03-01' })).toEqual(['Mow']);
		expect(await titles({ from: '2027-03-02' })).toEqual(['Edge']);
		expect(await titles({ to: '2027-03-09' })).toEqual(['Mow']);
		await expect(listLog(t.ctx(), { from: '2027-02-30' })).rejects.toMatchObject({
			code: 'invalid'
		});
	});
});

describe('tasks', () => {
	it('can be edited, but not their dates or anchor', async () => {
		const bed = await createArea(t.ctx(), { name: 'Front bed', kind: 'bed' });
		const trim = await trimCamellia();
		const changed = await updateTask(t.ctx(member), trim.id, {
			title: ' Trim ',
			notes: 'Lightly.',
			areaId: bed.id,
			...{ dueStart: '2027-06-01', anchor: null, status: 'done' }
		});
		expect(changed).toEqual({ ...trim, title: 'Trim', notes: 'Lightly.', areaId: bed.id });
		expect(await updateTask(t.ctx(), trim.id, {})).toEqual(changed);
		expect((await updateTask(t.ctx(), trim.id, { areaId: null })).areaId).toBeNull();
	});

	it('carry their origin and source', async () => {
		const one = await createTask(t.ctx(key), {
			...mow,
			origin: 'ai',
			sourceUrl: 'https://example.com/lawns'
		});
		expect([one.origin, one.sourceUrl]).toEqual(['ai', 'https://example.com/lawns']);
	});

	it('stay with an area that is archived, which takes no new ones', async () => {
		const bed = await createArea(t.ctx(), { name: 'Front bed', kind: 'bed' });
		const one = await createTask(t.ctx(), { ...mow, areaId: bed.id });
		const other = await createTask(t.ctx(), mow);
		await archiveArea(t.ctx(), bed.id);
		expect((await getTask(t.ctx(), one.id)).areaId).toBe(bed.id);
		expect((await updateTask(t.ctx(), one.id, { title: 'Weed', areaId: bed.id })).areaId).toBe(
			bed.id
		);
		await expect(createTask(t.ctx(), { ...mow, areaId: bed.id })).rejects.toMatchObject({
			code: 'invalid'
		});
		await expect(updateTask(t.ctx(), other.id, { areaId: bed.id })).rejects.toMatchObject({
			code: 'invalid'
		});
	});

	it.each(['nope', ' '])('has no area %j to go in', async (areaId) => {
		const one = await createTask(t.ctx(), mow);
		const refused = { name: 'AppError', code: 'not_found' };
		await expect(createTask(t.ctx(), { ...mow, areaId })).rejects.toMatchObject(refused);
		await expect(updateTask(t.ctx(), one.id, { areaId })).rejects.toMatchObject(refused);
		expect(await listTasks(t.ctx())).toEqual([one]);
	});

	it('refuses an area id with a NUL as invalid', async () => {
		const one = await createTask(t.ctx(), mow);
		const refused = { code: 'invalid', fields: { areaId: expect.any(String) as unknown } };
		await expect(createTask(t.ctx(), { ...mow, areaId: 'no\u0000pe' })).rejects.toMatchObject(
			refused
		);
		await expect(updateTask(t.ctx(), one.id, { areaId: 'no\u0000pe' })).rejects.toMatchObject(
			refused
		);
		expect(await listTasks(t.ctx())).toEqual([one]);
	});

	it("reads an empty area as none, as a form's 'No area' sends it", async () => {
		const bed = await createArea(t.ctx(), { name: 'Front bed', kind: 'bed' });
		expect((await createTask(t.ctx(), { ...mow, areaId: '' })).areaId).toBeNull();
		const one = await createTask(t.ctx(), { ...mow, areaId: bed.id });
		expect((await updateTask(t.ctx(), one.id, { areaId: '' })).areaId).toBeNull();
		expect((await updateTask(t.ctx(), one.id, { areaId: '' })).areaId).toBeNull();
	});

	test('bad input is refused', async () => {
		const anchor: Anchor = { eventId: bloom.id, edge: 'end', offsetDays: 0, windowDays: 7 };
		const bad: unknown[] = [
			{ ...mow, dueEnd: '2027-03-14' },
			{ ...mow, dueStart: '2027-02-30' },
			{ ...mow, title: '' },
			{ ...mow, title: '  ' },
			{ ...mow, title: 'x'.repeat(121) },
			{ ...mow, notes: 'x'.repeat(2001) },
			{ ...mow, origin: 'magic' },
			{ ...mow, sourceUrl: 'javascript:alert(1)' },
			{ ...mow, sourceUrl: 'ftp://example.com' },
			{ ...mow, sourceUrl: 'example.com' },
			{ ...mow, anchor },
			{ title: 'x', dueStart: '2027-03-15', anchor },
			{ title: 'x', dueStart: '2027-03-15' },
			{ title: 'x' },
			{ title: 'x', anchor: { ...anchor, windowDays: 0 } },
			{ title: 'x', anchor: { ...anchor, windowDays: 367 } },
			{ title: 'x', anchor: { ...anchor, windowDays: 1.5 } },
			{ title: 'x', anchor: { ...anchor, offsetDays: 731 } },
			{ title: 'x', anchor: { ...anchor, offsetDays: -731 } },
			{ title: 'x', anchor: { ...anchor, edge: 'middle' } }
		];
		for (const input of bad) {
			await expect(createTask(t.ctx(), input as TaskInput)).rejects.toMatchObject({
				code: 'invalid'
			});
		}
		await expect(
			createTask(t.ctx(), { title: 'x', anchor: { ...anchor, eventId: 'nope' } })
		).rejects.toMatchObject({ code: 'not_found' });
		expect(await t.db.$count(task)).toBe(0);

		const one = await createTask(t.ctx(), mow);
		await expect(
			rescheduleTask(t.ctx(), one.id, { dueStart: '2027-03-15', dueEnd: '2027-03-14' })
		).rejects.toMatchObject({ code: 'invalid' });
		await expect(updateTask(t.ctx(), one.id, { title: '' })).rejects.toMatchObject({
			code: 'invalid'
		});
		expect(await getTask(t.ctx(), one.id)).toEqual(one);
	});

	it('says when there is no such task', async () => {
		for (const call of [
			() => getTask(t.ctx(), 'nope'),
			() => updateTask(t.ctx(), 'nope', { title: 'x' }),
			() => rescheduleTask(t.ctx(), 'nope', { dueStart: '2027-03-15', dueEnd: '2027-03-15' }),
			() => completeTask(t.ctx(), 'nope'),
			() => skipTask(t.ctx(), 'nope'),
			() => reopenTask(t.ctx(), 'nope'),
			() => deleteTask(t.ctx(), 'nope')
		]) {
			await expect(call()).rejects.toMatchObject({ code: 'not_found' });
		}
	});

	test('listTasks filters', async () => {
		const bed = await createArea(t.ctx(), { name: 'Front bed', kind: 'bed' });
		const make = (title: string, dueStart: string, dueEnd: string, more = {}) =>
			createTask(t.ctx(), { title, dueStart, dueEnd, ...more });
		await make('later', '2027-05-01', '2027-05-03');
		await make('long', '2027-04-01', '2027-04-30', { areaId: bed.id });
		const short = await make('short', '2027-04-01', '2027-04-02');
		await createTask(t.ctx(undefined, new Date('2027-03-16T16:00:00Z')), {
			title: 'second',
			dueStart: '2027-05-01',
			dueEnd: '2027-05-03'
		});
		const titles = async (f?: Parameters<typeof listTasks>[1]) =>
			(await listTasks(t.ctx(), f)).map((one) => one.title);

		expect(await titles()).toEqual(['short', 'long', 'later', 'second']);
		expect(await titles({ areaId: bed.id })).toEqual(['long']);
		// Overlap, both ends counted.
		expect(await titles({ from: '2027-04-02', to: '2027-05-01' })).toEqual([
			'short',
			'long',
			'later',
			'second'
		]);
		expect(await titles({ from: '2027-04-03', to: '2027-04-30' })).toEqual(['long']);
		expect(await titles({ from: '2027-05-04' })).toEqual([]);
		expect(await titles({ to: '2027-03-31' })).toEqual([]);
		await completeTask(t.ctx(), short.id);
		expect(await titles({ status: 'todo' })).toEqual(['long', 'later', 'second']);
		expect(await titles({ status: 'done' })).toEqual(['short']);
		await expect(listTasks(t.ctx(), { from: '2027-02-30' })).rejects.toMatchObject({
			code: 'invalid'
		});
	});
});

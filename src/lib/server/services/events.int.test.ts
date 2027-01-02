import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, test } from 'vitest';
import type { Actor } from '../context';
import { area, event, task, yard } from '../db/schema';
import { setupTestDb } from '../testing/db';
import { archiveArea, createArea } from './areas';
import {
	confirmEvent,
	createEvent,
	deleteEvent,
	ensureYardEvents,
	getEvent,
	listAnchorChoices,
	listEvents,
	unconfirmEvent,
	updateEvent
} from './events';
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

const member: Actor = { type: 'user', id: 'member', name: 'Jo', role: 'member' };
const apiKey: Actor = { type: 'api_key', id: 'key', name: 'Script' };

const year2027 = { from: '2027-01-01', to: '2027-12-31' };
const camellia = {
	title: 'Camellia bloom',
	expectedStart: '2027-01-10',
	expectedEnd: '2027-04-10'
};

let t: Awaited<ReturnType<typeof setupTestDb>>;

beforeAll(async () => {
	t = await setupTestDb();
});
beforeEach(async () => {
	await t.db.delete(task);
	await t.db.delete(event);
	await t.db.delete(area);
	await t.db.delete(yard);
});
afterAll(async () => {
	await t?.drop();
});

/** The 2027 event of a kind, from the list. */
async function frost(kind: 'last_spring_frost' | 'first_fall_frost') {
	return (await listEvents(t.ctx(), year2027)).find((e) => e.kind === kind)!;
}

describe('frost events', () => {
	it('are made once for a year, from the profile', async () => {
		await saveYard(t.ctx(), profile);
		await ensureYardEvents(t.ctx(), 2027);
		await ensureYardEvents(t.ctx(), 2027);
		const evs = await listEvents(t.ctx(), year2027);
		expect(evs.map((e) => [e.kind, e.expectedStart, e.expectedEnd])).toEqual([
			['last_spring_frost', '2027-03-20', '2027-03-20'],
			['first_fall_frost', '2027-11-10', '2027-11-10']
		]);
		expect(evs[0]).toEqual({
			id: evs[0].id,
			kind: 'last_spring_frost',
			title: 'Last spring frost',
			subjectType: 'yard',
			subjectId: null,
			expectedStart: '2027-03-20',
			expectedEnd: '2027-03-20',
			actualStart: null,
			actualEnd: null,
			series: '',
			watch: null,
			actualBy: null,
			expectedBy: null,
			fallback: null
		});
		expect(evs[1].title).toBe('First fall frost');
		expect(await t.db.$count(event)).toBe(4); // 2027, and 2028 from saving the yard
	});

	it('are not made before there is a yard', async () => {
		await ensureYardEvents(t.ctx(), 2027);
		expect(await t.db.$count(event)).toBe(0);
	});

	it("are made for this year and next by the yard's date when the yard is saved", async () => {
		// Already 2028 in UTC, still 2027 in New York.
		await saveYard(t.ctx(undefined, new Date('2028-01-01T03:00:00Z')), profile);
		const evs = await listEvents(t.ctx(), { from: '2000-01-01', to: '2100-01-01' });
		expect(evs.map((e) => e.expectedStart)).toEqual([
			'2027-03-20',
			'2027-11-10',
			'2028-03-20',
			'2028-11-10'
		]);
	});

	test('a Feb 29 frost date lands on Feb 28 in a common year', async () => {
		await saveYard(t.ctx(), { ...profile, lastSpringFrost: '02-29' });
		await ensureYardEvents(t.ctx(), 2027);
		await ensureYardEvents(t.ctx(), 2028);
		const evs = await listEvents(t.ctx(), { from: '2027-01-01', to: '2028-12-31' });
		expect(evs.filter((e) => e.kind === 'last_spring_frost').map((e) => e.expectedStart)).toEqual([
			'2027-02-28',
			'2028-02-29'
		]);
	});

	test('expected frost dates follow the profile, confirmed or not', async () => {
		await saveYard(t.ctx(), profile);
		const spring = await frost('last_spring_frost');
		await confirmEvent(t.ctx(), spring.id, { edge: 'both', date: '2027-03-25' });

		await saveYard(t.ctx(), { ...profile, lastSpringFrost: '03-10', firstFallFrost: '11-01' });

		expect(await getEvent(t.ctx(), spring.id)).toMatchObject({
			expectedStart: '2027-03-10',
			expectedEnd: '2027-03-10',
			actualStart: '2027-03-25',
			actualEnd: '2027-03-25'
		});
		expect((await frost('first_fall_frost')).expectedStart).toBe('2027-11-01');
		expect(await t.db.$count(event)).toBe(4);
		// The confirmed one is still listed by the day it happened.
		expect(await listEvents(t.ctx(), { from: '2027-03-25', to: '2027-03-25' })).toHaveLength(1);
	});

	it('leave earlier years alone when the profile changes', async () => {
		await saveYard(t.ctx(), profile);
		await saveYard(t.ctx(undefined, new Date('2028-03-15T16:00:00Z')), {
			...profile,
			lastSpringFrost: '03-10'
		});
		expect((await frost('last_spring_frost')).expectedStart).toBe('2027-03-20');
	});

	it('cannot be deleted, renamed, moved or given to an area', async () => {
		await saveYard(t.ctx(), profile);
		const spring = await frost('last_spring_frost');
		const bed = await createArea(t.ctx(), { name: 'Front bed', kind: 'bed' });
		await expect(deleteEvent(t.ctx(), spring.id)).rejects.toMatchObject({ code: 'invalid' });
		for (const patch of [
			{ title: 'Frost' },
			{ expectedStart: '2027-03-01' },
			{ expectedEnd: '2027-03-30' },
			{ subjectType: 'area' as const, subjectId: bed.id }
		]) {
			await expect(updateEvent(t.ctx(), spring.id, patch)).rejects.toMatchObject({
				code: 'invalid'
			});
		}
		expect(await getEvent(t.ctx(), spring.id)).toEqual(spring);
		// Sent back unchanged, they are no change.
		const { title, expectedStart, expectedEnd } = spring;
		expect(await updateEvent(t.ctx(), spring.id, { title, expectedStart, expectedEnd })).toEqual(
			spring
		);
	});

	test("'both' sets start and end", async () => {
		await saveYard(t.ctx(), profile);
		const spring = await frost('last_spring_frost');
		const done = await confirmEvent(t.ctx(), spring.id, { edge: 'both', date: '2027-03-25' });
		expect([done.actualStart, done.actualEnd]).toEqual(['2027-03-25', '2027-03-25']);
	});

	it('stay whole when the profile moves past a day confirmed by one edge', async () => {
		await saveYard(t.ctx(), profile);
		const spring = await frost('last_spring_frost');
		await confirmEvent(t.ctx(), spring.id, { edge: 'start', date: '2027-03-25' });
		await saveYard(t.ctx(), { ...profile, lastSpringFrost: '04-10' });

		expect(await getEvent(t.ctx(), spring.id)).toMatchObject({
			expectedStart: '2027-04-10',
			expectedEnd: '2027-04-10',
			actualStart: '2027-03-25',
			actualEnd: '2027-03-25'
		});
		// The effective span is 25 March alone.
		const ids = async (from: string, to: string) =>
			(await listEvents(t.ctx(), { from, to })).map((e) => e.id);
		expect(await ids('2027-03-25', '2027-03-25')).toContain(spring.id);
		expect(await ids('2027-03-01', '2027-03-24')).not.toContain(spring.id);
		expect(await ids('2027-03-26', '2027-04-30')).not.toContain(spring.id);
	});

	it('move the tasks that follow them when confirmed, and back when that is undone', async () => {
		await saveYard(t.ctx(), profile);
		const spring = await frost('last_spring_frost');
		const { id } = await createTask(t.ctx(), {
			title: 'Plant out the tomatoes',
			anchor: { eventId: spring.id, edge: 'end', offsetDays: 7, windowDays: 7 }
		});
		const due = async () => {
			const { dueStart, dueEnd } = await getTask(t.ctx(), id);
			return [dueStart, dueEnd];
		};
		expect(await due()).toEqual(['2027-03-27', '2027-04-02']);
		await confirmEvent(t.ctx(), spring.id, { edge: 'both', date: '2027-03-25' });
		expect(await due()).toEqual(['2027-04-01', '2027-04-07']);
		await unconfirmEvent(t.ctx(), spring.id, { edge: 'both' });
		expect(await due()).toEqual(['2027-03-27', '2027-04-02']);
	});

	it('can have a confirmation cleared', async () => {
		await saveYard(t.ctx(), profile);
		const spring = await frost('last_spring_frost');
		await confirmEvent(t.ctx(), spring.id, { edge: 'both', date: '2027-03-25' });
		expect(await updateEvent(t.ctx(), spring.id, { actualStart: null, actualEnd: null })).toEqual(
			spring
		);
	});
});

describe('events', () => {
	it('can have the end confirmed, but not before the start', async () => {
		const bloom = await createEvent(t.ctx(), camellia);
		expect(bloom).toEqual({
			...camellia,
			id: bloom.id,
			kind: 'custom',
			subjectType: 'yard',
			subjectId: null,
			actualStart: null,
			actualEnd: null,
			series: '',
			watch: null,
			actualBy: null,
			expectedBy: null,
			fallback: null
		});
		const done = await confirmEvent(t.ctx(), bloom.id, { edge: 'end', date: '2027-04-02' });
		expect([done.actualStart, done.actualEnd]).toEqual([null, '2027-04-02']);
		await expect(
			confirmEvent(t.ctx(), bloom.id, { edge: 'end', date: '2027-01-05' })
		).rejects.toMatchObject({
			code: 'invalid', // before the (expected) start
			message: "The end can't be before the start date, 2027-01-10."
		});
		expect(await getEvent(t.ctx(), bloom.id)).toEqual(done);
	});

	it('cannot have the start confirmed after the end', async () => {
		const bloom = await createEvent(t.ctx(), camellia);
		await expect(
			confirmEvent(t.ctx(), bloom.id, { edge: 'start', date: '2027-04-11' })
		).rejects.toMatchObject({
			code: 'invalid',
			message: "The start can't be after the end date, 2027-04-10."
		});
		await confirmEvent(t.ctx(), bloom.id, { edge: 'end', date: '2027-04-02' });
		await expect(
			confirmEvent(t.ctx(), bloom.id, { edge: 'start', date: '2027-04-03' })
		).rejects.toMatchObject({
			code: 'invalid',
			message: "The start can't be after the end date, 2027-04-02."
		});
		const started = await confirmEvent(t.ctx(), bloom.id, { edge: 'start', date: '2027-04-02' });
		expect(started.actualStart).toBe('2027-04-02');
	});

	it('takes a confirmation of both on any date', async () => {
		const bloom = await createEvent(t.ctx(), camellia);
		const done = await confirmEvent(t.ctx(), bloom.id, { edge: 'both', date: '2027-05-01' });
		expect([done.actualStart, done.actualEnd]).toEqual(['2027-05-01', '2027-05-01']);
	});

	test("confirm with no date uses the yard's today", async () => {
		await saveYard(t.ctx(), profile);
		const bloom = await createEvent(t.ctx(), camellia);
		const now = new Date('2027-03-01T03:30:00Z');
		const done = await confirmEvent(t.ctx(undefined, now), bloom.id, { edge: 'both' });
		expect(done.actualStart).toBe('2027-02-28');
	});

	const oneDay = { title: 'Aerate', expectedStart: '2027-04-10', expectedEnd: '2027-04-10' };

	it.each(['start', 'end'] as const)(
		"confirms a one-day event whole when asked for its '%s'",
		async (edge) => {
			const { id } = await createEvent(t.ctx(), oneDay);
			// Either side of the expected day, which a single edge could not be.
			for (const date of ['2027-04-20', '2027-04-01']) {
				const done = await confirmEvent(t.ctx(), id, { edge, date });
				expect([done.actualStart, done.actualEnd]).toEqual([date, date]);
			}
		}
	);

	it('keeps both confirmations of a one-day event together when edited', async () => {
		const { id } = await createEvent(t.ctx(), oneDay);
		for (const field of ['actualStart', 'actualEnd'] as const) {
			const set = await updateEvent(t.ctx(), id, { [field]: '2027-04-12' });
			expect([set.actualStart, set.actualEnd]).toEqual(['2027-04-12', '2027-04-12']);
			const cleared = await updateEvent(t.ctx(), id, { [field]: null });
			expect([cleared.actualStart, cleared.actualEnd]).toEqual([null, null]);
		}
	});

	it.each(['actualStart', 'actualEnd'] as const)(
		'corrects a confirmed one-day event through %s, moving both dates',
		async (field) => {
			const { id } = await createEvent(t.ctx(), oneDay);
			await confirmEvent(t.ctx(), id, { edge: 'both', date: '2027-04-12' });
			// Earlier, then later.
			for (const date of ['2027-04-08', '2027-04-15']) {
				const done = await updateEvent(t.ctx(), id, { [field]: date });
				expect([done.actualStart, done.actualEnd]).toEqual([date, date]);
			}
		}
	);

	it('refuses a patch that gives a one-day event two different answers', async () => {
		const { id } = await createEvent(t.ctx(), oneDay);
		const confirmed = await confirmEvent(t.ctx(), id, { edge: 'both', date: '2027-04-12' });
		for (const patch of [
			{ actualStart: '2027-04-11', actualEnd: '2027-04-13' },
			{ actualStart: null, actualEnd: '2027-04-12' },
			{ actualStart: '2027-04-12', actualEnd: null }
		]) {
			await expect(updateEvent(t.ctx(), id, patch)).rejects.toMatchObject({
				code: 'invalid',
				message: 'A one-day event has one actual date. Give the same for both, or clear both.'
			});
		}
		expect(await getEvent(t.ctx(), id)).toEqual(confirmed);
	});

	it('will not become one day while confirmed over several', async () => {
		const { id } = await createEvent(t.ctx(), camellia);
		await updateEvent(t.ctx(), id, { actualStart: '2027-02-01', actualEnd: '2027-02-09' });
		const day = { expectedStart: '2027-04-10', expectedEnd: '2027-04-10' };
		await expect(updateEvent(t.ctx(), id, day)).rejects.toMatchObject({ code: 'invalid' });
		const done = await updateEvent(t.ctx(), id, { ...day, actualStart: '2027-02-03' });
		expect([done.actualStart, done.actualEnd]).toEqual(['2027-02-03', '2027-02-03']);
	});

	it('confirms the other edge when a half-confirmed event becomes one day', async () => {
		const { id } = await createEvent(t.ctx(), camellia);
		await confirmEvent(t.ctx(), id, { edge: 'start', date: '2027-02-01' });
		const done = await updateEvent(t.ctx(), id, {
			expectedStart: '2027-04-10',
			expectedEnd: '2027-04-10'
		});
		expect([done.actualStart, done.actualEnd]).toEqual(['2027-02-01', '2027-02-01']);
	});

	it('refuses an edit that would end the event before it starts, naming the date', async () => {
		const { id } = await createEvent(t.ctx(), camellia);
		await confirmEvent(t.ctx(), id, { edge: 'start', date: '2027-03-15' });
		await expect(updateEvent(t.ctx(), id, { expectedEnd: '2027-03-01' })).rejects.toMatchObject({
			code: 'invalid',
			fields: { expectedEnd: "The end can't be before the start date, 2027-03-15." }
		});
		await updateEvent(t.ctx(), id, { actualStart: null });
		await confirmEvent(t.ctx(), id, { edge: 'end', date: '2027-02-01' });
		await expect(updateEvent(t.ctx(), id, { expectedStart: '2027-02-15' })).rejects.toMatchObject({
			code: 'invalid',
			fields: { expectedStart: "The start can't be after the end date, 2027-02-01." }
		});
	});

	it('is never stored ending before it starts, however it is written', async () => {
		const { id } = await createEvent(t.ctx(), camellia);
		await expect(
			t.db.update(event).set({ actualEnd: '2027-01-01' }).where(eq(event.id, id))
		).rejects.toMatchObject({ cause: { constraint_name: 'event_span_ordered' } });
	});

	it('refuses input that does not fit', async () => {
		const bad = [
			{ title: 'x', expectedStart: '2027-05-02', expectedEnd: '2027-05-01' },
			{ title: '  ', expectedStart: '2027-05-01', expectedEnd: '2027-05-01' },
			{ title: 'x', expectedStart: '2027-02-30', expectedEnd: '2027-05-01' },
			{ title: 'x', expectedStart: '2027-05-01', expectedEnd: '2027-13-01' }
		];
		for (const input of bad) {
			await expect(createEvent(t.ctx(), input)).rejects.toMatchObject({ code: 'invalid' });
		}
		const bloom = await createEvent(t.ctx(), camellia);
		await expect(
			confirmEvent(t.ctx(), bloom.id, { edge: 'end', date: '2027-02-30' })
		).rejects.toMatchObject({ code: 'invalid' });
		await expect(
			updateEvent(t.ctx(), bloom.id, { actualStart: '2027-02-30' })
		).rejects.toMatchObject({ code: 'invalid' });
		await expect(
			updateEvent(t.ctx(), bloom.id, { expectedEnd: '2027-01-09' })
		).rejects.toMatchObject({ code: 'invalid' });
		await expect(
			listEvents(t.ctx(), { from: '2027-02-30', to: '2027-12-31' })
		).rejects.toMatchObject({ code: 'invalid' });
		expect(await t.db.$count(event)).toBe(1);
	});

	it('can be edited and deleted', async () => {
		const bloom = await createEvent(t.ctx(), camellia);
		const changed = await updateEvent(t.ctx(), bloom.id, {
			title: ' Bloom ',
			expectedEnd: '2027-04-20',
			actualStart: undefined
		});
		expect(changed).toEqual({ ...bloom, title: 'Bloom', expectedEnd: '2027-04-20' });
		await deleteEvent(t.ctx(), bloom.id);
		await expect(getEvent(t.ctx(), bloom.id)).rejects.toMatchObject({ code: 'not_found' });
		await expect(deleteEvent(t.ctx(), bloom.id)).rejects.toMatchObject({ code: 'not_found' });
		await expect(updateEvent(t.ctx(), bloom.id, {})).rejects.toMatchObject({ code: 'not_found' });
		await expect(confirmEvent(t.ctx(), bloom.id, { edge: 'both' })).rejects.toMatchObject({
			code: 'not_found'
		});
	});

	it('can belong to an area that is in use, and keeps it when the area is archived', async () => {
		const bed = await createArea(t.ctx(), { name: 'Front bed', kind: 'bed' });
		const forBed = { ...camellia, subjectType: 'area' as const, subjectId: bed.id };
		const bloom = await createEvent(t.ctx(), forBed);
		expect([bloom.subjectType, bloom.subjectId]).toEqual(['area', bed.id]);

		await archiveArea(t.ctx(), bed.id);
		await expect(createEvent(t.ctx(), forBed)).rejects.toMatchObject({ code: 'invalid' });
		await expect(createEvent(t.ctx(), { ...forBed, subjectId: 'nope' })).rejects.toMatchObject({
			code: 'not_found'
		});
		expect((await updateEvent(t.ctx(), bloom.id, { title: 'Bloom' })).subjectId).toBe(bed.id);

		const moved = await updateEvent(t.ctx(), bloom.id, { subjectType: 'yard' });
		expect([moved.subjectType, moved.subjectId]).toEqual(['yard', null]);
		await expect(
			updateEvent(t.ctx(), bloom.id, { subjectType: 'area', subjectId: bed.id })
		).rejects.toMatchObject({ code: 'invalid' });
	});

	it('refuses a subject that does not match its type', async () => {
		const bed = await createArea(t.ctx(), { name: 'Front bed', kind: 'bed' });
		await expect(createEvent(t.ctx(), { ...camellia, subjectType: 'area' })).rejects.toMatchObject({
			code: 'invalid'
		});
		await expect(createEvent(t.ctx(), { ...camellia, subjectId: bed.id })).rejects.toMatchObject({
			code: 'invalid'
		});
	});

	it('lists those whose effective dates overlap the range, by effective start', async () => {
		const bloom = await createEvent(t.ctx(), camellia);
		const later = await createEvent(t.ctx(), {
			title: 'Later',
			expectedStart: '2027-02-01',
			expectedEnd: '2027-02-05'
		});
		const titles = async (from: string, to: string) =>
			(await listEvents(t.ctx(), { from, to })).map((e) => e.title);

		expect(await titles('2027-04-10', '2027-05-01')).toEqual(['Camellia bloom']);
		expect(await titles('2027-04-11', '2027-05-01')).toEqual([]);
		expect(await titles('2027-01-01', '2027-01-09')).toEqual([]);
		expect(await titles('2027-01-01', '2027-12-31')).toEqual(['Camellia bloom', 'Later']);

		await confirmEvent(t.ctx(), bloom.id, { edge: 'start', date: '2027-03-01' });
		expect(await titles('2027-01-01', '2027-12-31')).toEqual(['Later', 'Camellia bloom']);
		expect(await titles('2027-01-15', '2027-01-20')).toEqual([]);
		await confirmEvent(t.ctx(), later.id, { edge: 'both', date: '2027-06-01' });
		expect(await titles('2027-06-01', '2027-06-30')).toEqual(['Later']);
	});

	it('is open to a member and to an API key', async () => {
		const bloom = await createEvent(t.ctx(member), camellia);
		await confirmEvent(t.ctx(apiKey), bloom.id, { edge: 'end', date: '2027-04-02' });
		await deleteEvent(t.ctx(member), bloom.id);
		expect(await listEvents(t.ctx(apiKey), year2027)).toEqual([]);
	});
});

describe('unconfirmEvent', () => {
	const confirmed = async () => {
		const { id } = await createEvent(t.ctx(), camellia);
		await confirmEvent(t.ctx(), id, { edge: 'start', date: '2027-01-15' });
		await confirmEvent(t.ctx(), id, { edge: 'end', date: '2027-04-02' });
		return id;
	};

	it('clears the one edge of a span', async () => {
		expect(await unconfirmEvent(t.ctx(), await confirmed(), { edge: 'start' })).toMatchObject({
			actualStart: null,
			actualEnd: '2027-04-02'
		});
		expect(await unconfirmEvent(t.ctx(), await confirmed(), { edge: 'end' })).toMatchObject({
			actualStart: '2027-01-15',
			actualEnd: null
		});
	});

	it('clears both', async () => {
		expect(await unconfirmEvent(t.ctx(), await confirmed(), { edge: 'both' })).toMatchObject({
			actualStart: null,
			actualEnd: null
		});
	});

	it.each(['start', 'end', 'both'] as const)(
		'clears a one-day event whole, whichever edge is named: %s',
		async (edge) => {
			const day = { ...camellia, expectedEnd: camellia.expectedStart };
			const { id } = await createEvent(t.ctx(), day);
			await confirmEvent(t.ctx(), id, { edge: 'both', date: '2027-01-12' });
			await unconfirmEvent(t.ctx(), id, { edge });
			expect(await getEvent(t.ctx(), id)).toMatchObject({ actualStart: null, actualEnd: null });
		}
	);

	it('is refused when what is expected would then be out of order', async () => {
		const { id } = await createEvent(t.ctx(), camellia);
		await confirmEvent(t.ctx(), id, { edge: 'both', date: '2027-01-02' });
		await expect(unconfirmEvent(t.ctx(), id, { edge: 'start' })).rejects.toMatchObject({
			code: 'invalid',
			fields: { actualStart: "The start can't be after the end date, 2027-01-02." }
		});
	});

	it('refuses an event that is not there', async () => {
		await expect(unconfirmEvent(t.ctx(), 'x', { edge: 'both' })).rejects.toMatchObject({
			code: 'not_found'
		});
	});
});

describe('milestones', () => {
	const row = (series: string) => ({
		id: randomUUID(),
		kind: 'milestone' as const,
		title: 'm',
		subjectType: 'yard' as const,
		series,
		year: 2027,
		expectedStart: '2027-02-24',
		expectedEnd: '2027-02-24'
	});
	const add = async () => {
		const values = row('milestone:soil_temp:rises:12.8');
		await t.db.insert(event).values(values);
		return values.id;
	};

	it('keeps two milestones in one year apart by their series, and refuses the same one twice', async () => {
		await t.db.insert(event).values(row('milestone:soil_temp:rises:12.8'));
		await t.db.insert(event).values(row('milestone:soil_temp:falls:21.1'));
		await expect(
			t.db.insert(event).values(row('milestone:soil_temp:rises:12.8'))
		).rejects.toThrow();
	});

	it('still makes one frost event of each kind a year', async () => {
		await saveYard(t.ctx(), profile);
		await ensureYardEvents(t.ctx(), 2027);
		await ensureYardEvents(t.ctx(), 2027);
		expect(await t.db.$count(event, eq(event.year, 2027))).toBe(2);
	});

	it('can only be confirmed, not edited or deleted', async () => {
		const id = await add();
		const bed = await createArea(t.ctx(), { name: 'Front bed', kind: 'bed' });
		for (const patch of [
			{ title: 'Other' },
			{ expectedStart: '2027-02-23' },
			{ subjectType: 'area' as const, subjectId: bed.id }
		]) {
			await expect(updateEvent(t.ctx(), id, patch)).rejects.toMatchObject({
				code: 'invalid',
				message: 'A milestone comes from the readings. Only confirm it here.'
			});
		}
		await expect(deleteEvent(t.ctx(), id)).rejects.toMatchObject({
			code: 'invalid',
			message: 'A milestone cannot be deleted.'
		});
	});

	it('records that a date was confirmed by hand, until it is cleared', async () => {
		const id = await add();
		const done = await confirmEvent(t.ctx(), id, { edge: 'both', date: '2027-02-26' });
		expect(done.actualBy).toBe('hand');
		const cleared = await unconfirmEvent(t.ctx(), id, { edge: 'both' });
		expect(cleared.actualBy).toBeNull();
	});

	it("takes the engine's confirmation over when a hand corrects it", async () => {
		const id = await add();
		await t.db
			.update(event)
			.set({ actualStart: '2027-02-25', actualEnd: '2027-02-25', actualBy: 'engine' })
			.where(eq(event.id, id));
		const done = await updateEvent(t.ctx(), id, { actualStart: '2027-02-27' });
		expect(done.actualBy).toBe('hand');
	});
});

test('a new task can follow what ended in the last 30 days or starts within the next year', async () => {
	// The yard has no profile here, so today is 2027-03-15.
	for (const [title, day] of [
		['31 days ago', '2027-02-12'],
		['30 days ago', '2027-02-13'],
		['In 365 days', '2028-03-14'],
		['In 366 days', '2028-03-15']
	]) {
		await createEvent(t.ctx(), { title, expectedStart: day, expectedEnd: day });
	}
	const choices = await listAnchorChoices(t.ctx());
	expect(choices.map(({ title }) => title)).toEqual(['30 days ago', 'In 365 days']);
});

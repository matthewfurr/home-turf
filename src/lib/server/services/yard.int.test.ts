import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor } from '../context';
import { agroSample, rainReading, soilReading, yard } from '../db/schema';
import { setupTestDb } from '../testing/db';
import { getYard, saveYard, yardToday } from './yard';
import { onYardMoved } from './yard-moved';

const ok = {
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

let t: Awaited<ReturnType<typeof setupTestDb>>;

beforeAll(async () => {
	t = await setupTestDb();
});
afterAll(async () => {
	await t?.drop();
});

describe('the yard profile', () => {
	it('is null before it is saved, and today is then the UTC date', async () => {
		expect(await getYard(t.ctx())).toBeNull();
		expect(await yardToday(t.ctx(undefined, new Date('2027-03-01T03:30:00Z')))).toBe('2027-03-01');
	});

	it('is kept in one row, which saving again replaces', async () => {
		await saveYard(t.ctx(), ok);
		expect((await getYard(t.ctx()))?.hardinessZone).toBe('8b');

		const later = new Date('2027-04-01T12:00:00Z');
		const saved = await saveYard(t.ctx(undefined, later), { ...ok, name: 'Our yard' });
		expect(saved).toEqual({ ...ok, name: 'Our yard', updatedAt: later });
		expect(await getYard(t.ctx())).toEqual(saved);
		expect(await t.db.$count(yard)).toBe(1);
	});

	it('gives today in its own time zone', async () => {
		expect(await yardToday(t.ctx(undefined, new Date('2027-03-01T03:30:00Z')))).toBe('2027-02-28');
	});

	it('can be saved by a member and by an API key', async () => {
		await saveYard(t.ctx(member), { ...ok, name: 'Jo was here' });
		expect((await getYard(t.ctx()))?.name).toBe('Jo was here');
		await saveYard(t.ctx(apiKey), { ...ok, name: 'By script' });
		expect((await getYard(t.ctx()))?.name).toBe('By script');
	});

	it('refuses input that does not fit, naming the field', async () => {
		await expect(saveYard(t.ctx(), { ...ok, hardinessZone: '14a' })).rejects.toMatchObject({
			code: 'invalid',
			fields: { hardinessZone: 'Choose a zone.' }
		});
	});
});

describe('when the yard is put somewhere else', () => {
	const moved = vi.fn(() => Promise.resolve());
	const reading = () =>
		t.db.insert(soilReading).values({
			date: '2027-03-14',
			depthCm: 6,
			source: 'open-meteo',
			meanC: 12,
			minC: 10,
			maxC: 14,
			fetchedAt: new Date()
		});

	beforeEach(async () => {
		onYardMoved(undefined);
		await t.db.delete(yard);
		await t.db.delete(soilReading);
		moved.mockClear();
		onYardMoved(moved);
	});
	afterAll(() => onYardMoved(undefined));

	it('asks for soil readings when the yard is first saved', async () => {
		await saveYard(t.ctx(), ok);
		expect(moved).toHaveBeenCalledTimes(1);
	});

	it('keeps the readings, and asks for none, when the location stays', async () => {
		await saveYard(t.ctx(), ok);
		await reading();
		moved.mockClear();
		await saveYard(t.ctx(), { ...ok, name: 'Our yard', placeName: 'Home', hardinessZone: '8a' });
		expect(moved).not.toHaveBeenCalled();
		expect(await t.db.$count(soilReading)).toBe(1);
	});

	it.each([{ latitude: 35 }, { longitude: -80 }, { timeZone: 'America/Chicago' }])(
		'drops the readings of the old place and asks again: %o',
		async (change) => {
			await saveYard(t.ctx(), ok);
			await reading();
			moved.mockClear();
			await saveYard(t.ctx(), { ...ok, ...change });
			expect(moved).toHaveBeenCalledTimes(1);
			expect(await t.db.$count(soilReading)).toBe(0);
		}
	);

	it('drops rainfall and Agromonitoring samples along with soil readings', async () => {
		await saveYard(t.ctx(), ok);
		await t.db
			.insert(rainReading)
			.values({ date: '2027-03-14', source: 'open-meteo', totalMm: 4, fetchedAt: new Date() });
		await t.db.insert(agroSample).values({ at: new Date(), t10C: 11 });
		await saveYard(t.ctx(), { ...ok, name: 'Our yard' });
		expect(await t.db.$count(rainReading)).toBe(1);
		expect(await t.db.$count(agroSample)).toBe(1);
		await saveYard(t.ctx(), { ...ok, latitude: 35 });
		expect(await t.db.$count(rainReading)).toBe(0);
		expect(await t.db.$count(agroSample)).toBe(0);
	});

	it('waits for readings being written for the old place, then drops them too', async () => {
		await saveYard(t.ctx(), ok);
		let moving: Promise<unknown> | undefined;
		// A writer, which holds the yard row while it writes.
		await t.db.transaction(async (tx) => {
			await tx.select().from(yard).for('update');
			moving = saveYard(t.ctx(), { ...ok, latitude: 35 });
			await vi.waitFor(async () => {
				const waiting = await t.db.execute(
					sql`select 1 from pg_stat_activity
						where datname = current_database() and wait_event_type = 'Lock'`
				);
				expect(waiting).toHaveLength(1);
			});
			await tx.insert(soilReading).values({
				date: '2027-03-14',
				depthCm: 6,
				source: 'open-meteo',
				meanC: 12,
				minC: 10,
				maxC: 14,
				fetchedAt: new Date()
			});
		});
		await moving;
		expect(await t.db.$count(soilReading)).toBe(0);
	});

	it('asks only once the save can be read', async () => {
		let seen: string | undefined;
		const read = new Promise<void>((resolve) => {
			onYardMoved(async () => {
				seen = (await getYard(t.ctx()))?.name;
				resolve();
			});
		});
		await saveYard(t.ctx(), ok);
		await read;
		expect(seen).toBe('Home');
	});

	it('asks for nothing when the save is refused', async () => {
		await expect(saveYard(t.ctx(), { ...ok, latitude: 91 })).rejects.toMatchObject({
			code: 'invalid'
		});
		expect(moved).not.toHaveBeenCalled();
	});

	it('saves without waiting for the request, and whether or not it fails', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		onYardMoved(() => new Promise(() => {}));
		await saveYard(t.ctx(), ok);

		const cause = new Error('no queue');
		onYardMoved(() => Promise.reject(cause));
		await saveYard(t.ctx(), { ...ok, latitude: 35 });
		expect((await getYard(t.ctx()))?.latitude).toBe(35);
		await vi.waitFor(() =>
			expect(error).toHaveBeenCalledWith('Soil readings could not be asked for:', cause)
		);
		error.mockRestore();
	});
});

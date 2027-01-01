import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor } from '../context';
import { agromonitoring, agroSample, soilReading, yard as yardTable } from '../db/schema';
import { setupTestDb } from '../testing/db';
import { agroStub } from '../testing/soil';
import { agroStatus, sampleAgroSoil, saveAgroKey } from './agromonitoring';
import { latestSoil, listSoil } from './soil';
import { saveYard } from './yard';

const yard = {
	name: 'Home',
	placeName: 'Columbia, South Carolina',
	latitude: 34.0,
	longitude: -81.03,
	timeZone: 'America/New_York',
	hardinessZone: '8b',
	lastSpringFrost: '03-20',
	firstFallFrost: '11-10'
};
const member: Actor = { type: 'user', id: 'jo', name: 'Jo', role: 'member' };
const march = { from: '2027-03-01', to: '2027-03-31' };

let t: Awaited<ReturnType<typeof setupTestDb>>;

beforeAll(async () => {
	t = await setupTestDb();
});
afterAll(async () => {
	await t?.drop();
});
beforeEach(async () => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
	await t.db.delete(agromonitoring);
	await t.db.delete(agroSample);
	await t.db.delete(soilReading);
	await t.db.delete(yardTable);
	await saveYard(t.ctx(), yard);
});

const openMeteo = (date: string, meanC: number) =>
	t.db.insert(soilReading).values({
		date,
		depthCm: 6,
		source: 'open-meteo',
		meanC,
		minC: meanC,
		maxC: meanC,
		fetchedAt: t.ctx().now
	});

const account = async () => (await t.db.select().from(agromonitoring))[0];

describe('the key', () => {
	it('is the owner’s alone to set', async () => {
		await expect(saveAgroKey(t.ctx(member), 'k')).rejects.toMatchObject({ code: 'forbidden' });
		await expect(saveAgroKey(t.ctx({ type: 'system' }), 'k')).rejects.toMatchObject({
			code: 'forbidden'
		});
		expect(await agroStatus(t.ctx())).toEqual({ hasKey: false });
	});

	it('is trimmed, and only said to be there', async () => {
		await saveAgroKey(t.ctx(), '  abc  ');
		expect((await account()).apiKey).toBe('abc');
		expect(await agroStatus(t.ctx())).toEqual({ hasKey: true });
	});

	it('is refused when it is too long to be one', async () => {
		await expect(saveAgroKey(t.ctx(), 'x'.repeat(101))).rejects.toMatchObject({
			code: 'invalid'
		});
		expect(await account()).toBeUndefined();
	});

	it('keeps the polygon when saved again, and forgets it when it changes', async () => {
		await saveAgroKey(t.ctx(), 'k');
		await sampleAgroSoil(t.ctx(), agroStub());
		await saveAgroKey(t.ctx(), 'k');
		expect((await account()).polygonId).toBe('polygon-1');
		// It belongs to the account the old key was for.
		await saveAgroKey(t.ctx(), 'other');
		expect((await account()).polygonId).toBeNull();
	});

	it.each([null, '', '  '])('saved as %o is removed, with its readings', async (none) => {
		await openMeteo('2027-03-15', 10);
		await saveAgroKey(t.ctx(), 'k');
		await sampleAgroSoil(t.ctx(), agroStub());
		await saveAgroKey(t.ctx(), none);
		expect(await agroStatus(t.ctx())).toEqual({ hasKey: false });
		expect(await t.db.$count(agroSample)).toBe(0);
		expect(await listSoil(t.ctx(), march)).toMatchObject([
			{ date: '2027-03-15', meanC: 10, source: 'open-meteo' }
		]);
		expect(await t.db.$count(soilReading)).toBe(1);
	});
});

describe('a sample', () => {
	it('is not asked for without a key', async () => {
		const fetchFn = agroStub();
		expect(await sampleAgroSoil(t.ctx(), fetchFn)).toBe(false);
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('is not asked for before there is a yard', async () => {
		await saveAgroKey(t.ctx(), 'k');
		await t.db.delete(yardTable);
		const fetchFn = agroStub();
		expect(await sampleAgroSoil(t.ctx(), fetchFn)).toBe(false);
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('makes the polygon once', async () => {
		await saveAgroKey(t.ctx(), 'k');
		const fetchFn = agroStub();
		expect(await sampleAgroSoil(t.ctx(), fetchFn)).toBe(true);
		await sampleAgroSoil(t.ctx(), fetchFn);
		const paths = fetchFn.mock.calls.map(([url]) => new URL(url as URL).pathname);
		expect(paths).toEqual(['/agro/1.0/polygons', '/agro/1.0/soil', '/agro/1.0/soil']);
	});

	it('makes the day’s figure the mean of its samples', async () => {
		await saveAgroKey(t.ctx(), 'k');
		await sampleAgroSoil(t.ctx(), agroStub({ t10C: 12, at: new Date('2027-03-14T10:00:00Z') }));
		// 15 March by UTC, and still the 14th in New York.
		await sampleAgroSoil(t.ctx(), agroStub({ t10C: 14, at: new Date('2027-03-15T02:00:00Z') }));
		const [row, ...rest] = await t.db.select().from(soilReading);
		expect(rest).toEqual([]);
		expect(row).toMatchObject({ date: '2027-03-14', depthCm: 10, source: 'agromonitoring' });
		expect(row.meanC).toBeCloseTo(13);
		expect(row.minC).toBeCloseTo(12);
		expect(row.maxC).toBeCloseTo(14);
	});

	it('counts once when the service gives the same one twice', async () => {
		await saveAgroKey(t.ctx(), 'k');
		await sampleAgroSoil(t.ctx(), agroStub({ t10C: 12 }));
		await sampleAgroSoil(t.ctx(), agroStub({ t10C: 12 }));
		expect(await t.db.$count(agroSample)).toBe(1);
	});

	it('leaves the readings as they are when the key stops working', async () => {
		await openMeteo('2027-03-14', 10);
		await saveAgroKey(t.ctx(), 'k');
		await expect(sampleAgroSoil(t.ctx(), agroStub({ status: 401 }))).rejects.toMatchObject({
			code: 'unauthorized'
		});
		expect(await listSoil(t.ctx(), march)).toMatchObject([
			{ date: '2027-03-14', meanC: 10, source: 'open-meteo' }
		]);
	});
});

describe('the figure for a day', () => {
	it('is Agromonitoring’s where there is one, and Open-Meteo’s otherwise', async () => {
		await openMeteo('2027-03-13', 10);
		await openMeteo('2027-03-14', 11);
		await saveAgroKey(t.ctx(), 'k');
		await sampleAgroSoil(t.ctx(), agroStub({ t10C: 13, at: new Date('2027-03-14T15:00:00Z') }));
		expect(await listSoil(t.ctx(), march)).toMatchObject([
			{ date: '2027-03-13', meanC: 10, source: 'open-meteo' },
			{ date: '2027-03-14', meanC: 13, source: 'agromonitoring' }
		]);
		expect(await latestSoil(t.ctx())).toMatchObject({
			date: '2027-03-14',
			source: 'agromonitoring'
		});
		// A slice counts days, not rows.
		expect(await listSoil(t.ctx(), { ...march, limit: 1, offset: 1 })).toMatchObject([
			{ date: '2027-03-14', source: 'agromonitoring' }
		]);
		// A newer day with only Open-Meteo's is still the latest.
		await openMeteo('2027-03-15', 9);
		expect(await latestSoil(t.ctx())).toMatchObject({ date: '2027-03-15', source: 'open-meteo' });
	});
});

describe('when the yard moves', () => {
	const elsewhere = { ...yard, latitude: 35 };

	it('forgets the polygon, and makes a new one at the next sample', async () => {
		await saveAgroKey(t.ctx(), 'k');
		await sampleAgroSoil(t.ctx(), agroStub());
		await saveYard(t.ctx(), elsewhere);
		expect(await account()).toMatchObject({ apiKey: 'k', polygonId: null });
		expect(await t.db.$count(soilReading)).toBe(0);

		const fetchFn = agroStub({ polygonId: 'polygon-2' });
		await sampleAgroSoil(t.ctx(), fetchFn);
		expect(fetchFn).toHaveBeenCalledTimes(2);
		expect((await account()).polygonId).toBe('polygon-2');
	});

	/** Does something else before the answer to the request for `ending` arrives. */
	const meanwhile = (ending: string, change: () => Promise<unknown>) => {
		const answer = agroStub();
		return vi.fn<typeof fetch>(async (input, init) => {
			if (new URL(input as URL).pathname.endsWith(ending)) await change();
			return answer(input, init);
		});
	};

	it('does not keep a polygon made for the place it left', async () => {
		await saveAgroKey(t.ctx(), 'k');
		const fetchFn = meanwhile('/polygons', () => saveYard(t.ctx(), elsewhere));
		expect(await sampleAgroSoil(t.ctx(), fetchFn)).toBe(false);
		expect((await account()).polygonId).toBeNull();
		expect(fetchFn).toHaveBeenCalledTimes(1);
	});

	it('does not store a sample of the place it left', async () => {
		await saveAgroKey(t.ctx(), 'k');
		const fetchFn = meanwhile('/soil', () => saveYard(t.ctx(), elsewhere));
		expect(await sampleAgroSoil(t.ctx(), fetchFn)).toBe(false);
		expect(await t.db.$count(agroSample)).toBe(0);
		expect(await t.db.$count(soilReading)).toBe(0);
	});

	it('does not store a sample for a key removed during the fetch', async () => {
		await saveAgroKey(t.ctx(), 'k');
		const fetchFn = meanwhile('/soil', () => saveAgroKey(t.ctx(), null));
		expect(await sampleAgroSoil(t.ctx(), fetchFn)).toBe(false);
		expect(await t.db.$count(agroSample)).toBe(0);
		expect(await t.db.$count(soilReading)).toBe(0);
	});
});

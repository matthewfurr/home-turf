import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { soilReading } from '../db/schema';
import { setupTestDb } from '../testing/db';
import { weatherDown, weatherStub } from '../testing/soil';
import { latestSoil, listSoil, refreshSoil, SOIL_DEPTH_CM } from './soil';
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

let t: Awaited<ReturnType<typeof setupTestDb>>;

beforeAll(async () => {
	t = await setupTestDb();
});
afterAll(async () => {
	await t?.drop();
});
beforeEach(() => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('soil temperature', () => {
	it('no yard yet: refresh stores nothing and does not throw', async () => {
		const fetchFn = weatherStub();
		expect(await refreshSoil(t.ctx(), fetchFn)).toBe(0);
		expect(fetchFn).not.toHaveBeenCalled();
		expect(await latestSoil(t.ctx())).toBeNull();
	});

	it('stores the days before today, once each', async () => {
		await saveYard(t.ctx(), yard);
		const fetchFn = weatherStub({ soilC: 10 });
		expect(await refreshSoil(t.ctx(), fetchFn)).toBe(8);
		const url = new URL(fetchFn.mock.calls[0][0] as URL);
		expect(url.searchParams.get('latitude')).toBe('34');
		expect(url.searchParams.get('longitude')).toBe('-81.03');
		expect(url.searchParams.get('timezone')).toBe('America/New_York');

		const later = new Date('2027-03-15T20:00:00Z');
		expect(await refreshSoil(t.ctx(undefined, later), weatherStub({ soilC: 12 }))).toBe(8);
		expect(await t.db.$count(soilReading)).toBe(8);
		expect(await latestSoil(t.ctx())).toEqual({
			date: '2027-03-14',
			meanC: 12,
			minC: 12,
			maxC: 12
		});
		const [row] = await t.db.select().from(soilReading).limit(1);
		expect(row).toMatchObject({ depthCm: SOIL_DEPTH_CM, source: 'open-meteo', fetchedAt: later });
	});

	it("takes today from the yard's time zone", async () => {
		// Still 14 March in New York, so that day is not over.
		const night = new Date('2027-03-15T02:00:00Z');
		expect(await refreshSoil(t.ctx(undefined, night), weatherStub())).toBe(7);
	});

	it('lists a range of days, the earliest first', async () => {
		const days = await listSoil(t.ctx(), { from: '2027-03-12', to: '2027-03-13' });
		expect(days.map((day) => day.date)).toEqual(['2027-03-12', '2027-03-13']);
		await expect(listSoil(t.ctx(), { from: '2027-03-12', to: 'soon' })).rejects.toMatchObject({
			code: 'invalid'
		});
	});

	it('an outage keeps the last reading', async () => {
		await expect(refreshSoil(t.ctx(), weatherDown())).rejects.toMatchObject({
			code: 'unavailable'
		});
		expect((await latestSoil(t.ctx()))?.date).toBe('2027-03-14');
	});
});

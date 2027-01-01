import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rainReading } from '../db/schema';
import { setupTestDb } from '../testing/db';
import { listRain, rainOver, storeRain } from './rain';

const march = { from: '2027-03-01', to: '2027-03-31' };

let t: Awaited<ReturnType<typeof setupTestDb>>;

beforeAll(async () => {
	t = await setupTestDb();
});
afterAll(async () => {
	await t?.drop();
});
beforeEach(async () => {
	await t.db.delete(rainReading);
});

describe('rainfall', () => {
	it('stores a day once, and the later figure wins', async () => {
		await storeRain(t.ctx(), [{ date: '2027-03-10', totalMm: 4 }]);
		await storeRain(t.ctx(), [{ date: '2027-03-10', totalMm: 6 }]);
		expect(await listRain(t.ctx(), march)).toEqual([{ date: '2027-03-10', totalMm: 6 }]);
	});

	it('stores nothing when there are no days', async () => {
		await storeRain(t.ctx(), []);
		expect(await listRain(t.ctx(), march)).toEqual([]);
	});

	it('lists a range of days, the earliest first, a page at a time', async () => {
		await storeRain(t.ctx(), [
			{ date: '2027-03-12', totalMm: 3 },
			{ date: '2027-03-10', totalMm: 1 },
			{ date: '2027-03-11', totalMm: 2 },
			{ date: '2027-04-01', totalMm: 9 }
		]);
		expect((await listRain(t.ctx(), march)).map((day) => day.totalMm)).toEqual([1, 2, 3]);
		expect(await listRain(t.ctx(), { ...march, limit: 1, offset: 1 })).toEqual([
			{ date: '2027-03-11', totalMm: 2 }
		]);
		await expect(listRain(t.ctx(), { from: '2027-03-01', to: 'soon' })).rejects.toMatchObject({
			code: 'invalid'
		});
	});

	it('sums the days before today, and says nothing when a day is missing', async () => {
		await storeRain(t.ctx(), [
			{ date: '2027-03-12', totalMm: 1 },
			{ date: '2027-03-13', totalMm: 2 },
			{ date: '2027-03-14', totalMm: 3 },
			// Today is not one of the days before it.
			{ date: '2027-03-15', totalMm: 50 }
		]);
		expect(await rainOver(t.ctx(), 3)).toBe(6);
		expect(await rainOver(t.ctx(), 4)).toBeNull();
	});
});

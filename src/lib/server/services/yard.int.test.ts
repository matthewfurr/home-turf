import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Actor } from '../context';
import { yard } from '../db/schema';
import { setupTestDb } from '../testing/db';
import { getYard, saveYard, yardToday } from './yard';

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

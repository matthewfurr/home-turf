import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Actor } from '../context';
import { area } from '../db/schema';
import { setupTestDb } from '../testing/db';
import { archiveArea, createArea, listAreas, updateArea } from './areas';

const member: Actor = { type: 'user', id: 'member', name: 'Jo', role: 'member' };
const apiKey: Actor = { type: 'api_key', id: 'key', name: 'Script' };

let t: Awaited<ReturnType<typeof setupTestDb>>;

beforeAll(async () => {
	t = await setupTestDb();
});
afterEach(async () => {
	await t.db.delete(area);
});
afterAll(async () => {
	await t?.drop();
});

describe('areas', () => {
	it('leaves an archived area out of the list unless asked', async () => {
		const a = await createArea(t.ctx(), { name: 'Back lawn', kind: 'lawn' });
		await archiveArea(t.ctx(), a.id);
		expect(await listAreas(t.ctx())).toEqual([]);
		expect((await listAreas(t.ctx(), { includeArchived: true })).length).toBe(1);
	});

	it('keeps the first archive time when archived twice', async () => {
		const a = await createArea(t.ctx(), { name: 'Back lawn', kind: 'lawn' });
		await archiveArea(t.ctx(), a.id);
		await archiveArea(t.ctx(undefined, new Date('2027-05-01T00:00:00Z')), a.id);
		const [archived] = await listAreas(t.ctx(), { includeArchived: true });
		expect(archived.archivedAt).toEqual(t.ctx().now);
	});

	it('trims the name, and lists by name', async () => {
		await createArea(t.ctx(), { name: 'Side bed', kind: 'bed' });
		const a = await createArea(t.ctx(), { name: '  Front planting ', kind: 'planting' });
		expect(a).toEqual({
			id: a.id,
			name: 'Front planting',
			kind: 'planting',
			notes: '',
			archivedAt: null
		});
		expect((await listAreas(t.ctx())).map((x) => x.name)).toEqual(['Front planting', 'Side bed']);
	});

	it('changes only what the patch names', async () => {
		const a = await createArea(t.ctx(), { name: 'Back lawn', kind: 'lawn', notes: 'Shady' });
		expect(await updateArea(t.ctx(), a.id, { name: 'Back bed', kind: 'bed' })).toEqual({
			...a,
			name: 'Back bed',
			kind: 'bed'
		});
		expect((await updateArea(t.ctx(), a.id, { notes: '' })).notes).toBe('');
		expect((await updateArea(t.ctx(), a.id, {})).name).toBe('Back bed');
	});

	it('refuses input that does not fit, naming the field', async () => {
		await expect(createArea(t.ctx(), { name: '', kind: 'lawn' })).rejects.toMatchObject({
			code: 'invalid'
		});
		await expect(createArea(t.ctx(), { name: 'x'.repeat(81), kind: 'lawn' })).rejects.toMatchObject(
			{ code: 'invalid', fields: { name: 'Use 80 characters or fewer.' } }
		);
		await expect(
			createArea(t.ctx(), { name: 'Pond', kind: 'pond' as 'bed' })
		).rejects.toMatchObject({ code: 'invalid', fields: { kind: 'Choose a kind.' } });
		const a = await createArea(t.ctx(), { name: 'x'.repeat(80), kind: 'lawn' });
		await expect(updateArea(t.ctx(), a.id, { notes: 'x'.repeat(2001) })).rejects.toMatchObject({
			code: 'invalid',
			fields: { notes: 'Use 2,000 characters or fewer.' }
		});
	});

	it('does not find an area that is not there', async () => {
		await expect(updateArea(t.ctx(), 'nope', { name: 'x' })).rejects.toMatchObject({
			code: 'not_found'
		});
		await expect(archiveArea(t.ctx(), 'nope')).rejects.toMatchObject({ code: 'not_found' });
	});

	it('is open to a member and to an API key', async () => {
		const a = await createArea(t.ctx(member), { name: 'Back lawn', kind: 'lawn' });
		await updateArea(t.ctx(apiKey), a.id, { name: 'Lawn' });
		await archiveArea(t.ctx(member), a.id);
		expect(await listAreas(t.ctx(apiKey))).toEqual([]);
	});
});

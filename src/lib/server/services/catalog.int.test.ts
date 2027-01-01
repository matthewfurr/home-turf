import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { baseEntry, type KindRegistry } from '../catalog/kinds';
import type { Actor } from '../context';
import { catalogEntry, catalogOverride } from '../db/schema';
import { setupTestDb } from '../testing/db';
import { registry } from '../testing/fixtures/data/sample-kind';
import {
	clearOverride,
	createUserEntry,
	getEntry,
	listEntries,
	loadCatalog,
	setOverride
} from './catalog';

const member: Actor = { type: 'user', id: 'member', name: 'Jo', role: 'member' };
const apiKey: Actor = { type: 'api_key', id: 'key', name: 'Script' };

const fixtures = path.resolve(import.meta.dirname, '../testing/fixtures/data');
const [v1, v2, v3, mixed] = ['v1', 'v2', 'v3', 'mixed'].map((name) => path.join(fixtures, name));

const sources = [{ title: 'Mine', url: 'https://example.com/mine' }];
const mine = { slug: 'mine', name: 'Mine', rate: 1, sources };

let t: Awaited<ReturnType<typeof setupTestDb>>;
const now = new Date('2027-03-15T16:00:00Z');
const load = (dir: string, kindRegistry: KindRegistry = registry) =>
	loadCatalog(t.db, { dir, registry: kindRegistry, now });
const get = (slug: string) => getEntry(t.ctx(), 'sample', slug);
const override = (slug: string, field: string, value: unknown) =>
	setOverride(t.ctx(), 'sample', slug, field, value, registry);
const slugs = async (opts?: { includeRetired?: boolean }) =>
	(await listEntries(t.ctx(), 'sample', opts)).map((e) => e.slug);
const rows = async () => [
	await t.db.select().from(catalogEntry).orderBy(catalogEntry.kind, catalogEntry.slug),
	await t.db.select().from(catalogOverride).orderBy(catalogOverride.slug, catalogOverride.field)
];

beforeAll(async () => {
	t = await setupTestDb();
});
beforeEach(async () => {
	await load(v1);
	await override('alpha', 'rate', 12);
});
afterEach(async () => {
	await t.db.delete(catalogOverride);
	await t.db.delete(catalogEntry);
});
afterAll(async () => {
	await t?.drop();
});

describe('loading bundled data', () => {
	it('follows the bundled data in untouched fields and keeps overridden ones', async () => {
		const r = await load(v2);
		const e = await get('alpha');
		expect(e?.data).toMatchObject({ rate: 12, name: 'Alpha two' });
		expect(e?.overriddenFields).toEqual(['rate']);
		expect(e?.flaggedFields).toEqual(['rate']);
		expect(r).toEqual({ loaded: 2, retired: 0, flagged: 1, problems: [] });
	});

	it('changes nothing when the same files are loaded again', async () => {
		await load(v2);
		const first = await load(v3);
		const before = await rows();
		expect(await load(v3)).toEqual(first);
		expect(first).toEqual({ loaded: 1, retired: 1, flagged: 1, problems: [] });
		expect(await rows()).toEqual(before);
	});

	it('dates what it retires and flags by the time it is given', async () => {
		await load(v2);
		await load(v3);
		const [entries, overrides] = await rows();
		expect(entries).toContainEqual(expect.objectContaining({ slug: 'beta', retiredAt: now }));
		expect(overrides).toContainEqual(expect.objectContaining({ slug: 'alpha', flaggedAt: now }));
	});

	it('does not flag an override when only another field changes', async () => {
		await override('alpha', 'notes', 'Mine');
		await load(v2);
		expect((await get('alpha'))?.flaggedFields).toEqual(['rate']);
	});

	it('drops the flag when the bundled value goes back, or the override is set again', async () => {
		await load(v2);
		await load(v1);
		expect((await get('alpha'))?.flaggedFields).toEqual([]);
		await load(v2);
		expect((await override('alpha', 'rate', 12)).flaggedFields).toEqual([]);
		expect((await load(v2)).flagged).toBe(0);
	});

	it('retires a removed entry, and brings it back with its overrides', async () => {
		await override('beta', 'name', 'My beta');
		await load(v3);
		const gone = await get('beta');
		expect(gone?.retired).toBe(true);
		expect(gone?.data).toMatchObject({ name: 'My beta', rate: 20 });
		expect(await slugs()).toEqual(['alpha']);
		expect(await slugs({ includeRetired: true })).toEqual(['alpha', 'beta']);

		await load(v2);
		expect(await get('beta')).toMatchObject({ retired: false, overriddenFields: ['name'] });
		expect(await slugs()).toEqual(['alpha', 'beta']);
	});

	it('reports a bad file and leaves its earlier copy as it was, not retired', async () => {
		const r = await load(mixed);
		expect(r.problems.map((p) => p.file)).toEqual(['sample/beta.yaml']);
		expect(r).toMatchObject({ loaded: 2, retired: 0 });
		expect(await get('beta')).toMatchObject({ retired: false, data: { rate: 20 } });
		expect(await slugs()).toEqual(['alpha', 'beta', 'gamma']);
	});

	it('retires nothing of a kind it no longer knows while the files are there', async () => {
		const r = await load(v1, {});
		expect(r.problems.length).toBe(2);
		expect(r.retired).toBe(0);
		expect(await slugs()).toEqual(['alpha', 'beta']);
	});

	it('changes nothing when the folder is not there, and says where it looked', async () => {
		await load(v3);
		const before = await rows();
		const absent = path.join(fixtures, 'absent');
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		try {
			expect(await load(absent)).toEqual({ loaded: 0, retired: 1, flagged: 1, problems: [] });
			expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(absent));
			expect(warn.mock.calls[0][0]).toContain('not found');
		} finally {
			warn.mockRestore();
		}
		expect(await rows()).toEqual(before);
	});

	it('retires everything when the folder is there and empty', async () => {
		const dir = await mkdtemp(path.join(tmpdir(), 'ht-data-'));
		try {
			expect(await load(dir)).toEqual({ loaded: 0, retired: 2, flagged: 0, problems: [] });
			expect(await slugs()).toEqual([]);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	it('retires nothing of a kind that is not strict', async () => {
		const loose = { sample: baseEntry.strip() };
		const r = await load(v1, loose);
		expect(r).toMatchObject({ loaded: 0, retired: 0 });
		expect(r.problems.length).toBe(2);
		expect(await slugs()).toEqual(['alpha', 'beta']);
	});

	it('retires despite a stray file named like a kind', async () => {
		const dir = await mkdtemp(path.join(tmpdir(), 'ht-data-'));
		try {
			await writeFile(path.join(dir, 'sample.yaml'), 'x: 1\n');
			await writeFile(path.join(dir, 'sample.yml'), 'x: 1\n');
			const r = await load(dir);
			expect(r.problems.map((p) => p.file)).toEqual(['sample.yaml', 'sample.yml']);
			expect(r.retired).toBe(2);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	it('retires nothing behind a link it will not follow', async () => {
		const dir = await mkdtemp(path.join(tmpdir(), 'ht-data-'));
		try {
			await symlink(path.join(v1, 'sample'), path.join(dir, 'sample'));
			expect(await load(dir)).toMatchObject({ loaded: 0, retired: 0 });
			await rm(path.join(dir, 'sample'));
			await mkdir(path.join(dir, 'sample'));
			await symlink(path.join(v1, 'sample/alpha.yaml'), path.join(dir, 'sample/alpha.yaml'));
			expect(await load(dir)).toMatchObject({ loaded: 0, retired: 1 });
			expect(await slugs()).toEqual(['alpha']);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	it('never changes a user entry added while it is loading', async () => {
		let pending: ReturnType<typeof load> | undefined;
		await t.db.transaction(async (tx) => {
			// Not committed yet, so the load does not see it and goes on to write its own.
			await createUserEntry({ ...t.ctx(), db: tx }, 'sample', { ...mine, slug: 'gamma' }, registry);
			pending = load(mixed);
			await vi.waitFor(async () => {
				const waiting = await t.db.execute(
					sql`select 1 from pg_stat_activity
						where datname = current_database() and wait_event_type = 'Lock'`
				);
				expect(waiting.length).toBeGreaterThan(0);
			});
		});
		const r = await pending;
		expect(r?.problems.map((p) => p.file)).toEqual(['sample/beta.yaml', 'sample/gamma.yaml']);
		expect(r?.loaded).toBe(1);
		expect(await get('gamma')).toMatchObject({ origin: 'user', data: { name: 'Mine' } });
	});

	it('takes no notice of the order of keys', async () => {
		const dir = await mkdtemp(path.join(tmpdir(), 'ht-data-'));
		try {
			await cp(v1, dir, { recursive: true });
			await writeFile(
				path.join(dir, 'sample/alpha.yaml'),
				'sources:\n  - url: https://example.com/alpha\n    title: Example source\nrate: 10\nname: Alpha\nslug: alpha\n'
			);
			await override('alpha', 'sources', sources);
			const before = await rows();
			expect((await load(dir)).flagged).toBe(0);
			expect(await rows()).toEqual(before);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	it('leaves a user’s entry alone when a bundled one takes its slug', async () => {
		await createUserEntry(t.ctx(), 'sample', { ...mine, slug: 'gamma' }, registry);
		const r = await load(mixed);
		expect(r.problems.map((p) => p.file)).toEqual(['sample/beta.yaml', 'sample/gamma.yaml']);
		expect(await get('gamma')).toMatchObject({ origin: 'user', data: { name: 'Mine' } });
	});
});

describe('overrides', () => {
	it('returns to the bundled value when cleared', async () => {
		await load(v2);
		const e = await clearOverride(t.ctx(), 'sample', 'alpha', 'rate');
		expect(e.data.rate).toBe(11);
		expect(e.overriddenFields).toEqual([]);
		expect(e.flaggedFields).toEqual([]);
	});

	it('does not mind clearing a field that has none', async () => {
		const e = await clearOverride(t.ctx(), 'sample', 'alpha', 'name');
		expect(e.overriddenFields).toEqual(['rate']);
	});

	it('is allowed to equal the bundled value, and then stays when that changes', async () => {
		await override('alpha', 'name', 'Alpha');
		await load(v2);
		const e = await get('alpha');
		expect(e?.data.name).toBe('Alpha');
		expect(e?.flaggedFields).toEqual(['name', 'rate']);
	});

	it('flags a field the bundled data gains', async () => {
		await override('alpha', 'notes', 'Mine');
		const dir = await mkdtemp(path.join(tmpdir(), 'ht-data-'));
		try {
			await cp(v1, dir, { recursive: true });
			await writeFile(
				path.join(dir, 'sample/alpha.yaml'),
				'slug: alpha\nname: Alpha\nrate: 10\nnotes: Theirs\nsources:\n  - title: Example source\n    url: https://example.com/alpha\n'
			);
			await load(dir);
			expect((await get('alpha'))?.flaggedFields).toEqual(['notes']);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	it('keeps text that looks like JSON as text', async () => {
		for (const text of ['12', 'true', 'null', '{"a":1}', '"quoted"']) {
			expect((await override('alpha', 'name', text)).data.name).toBe(text);
			expect((await get('alpha'))?.data.name).toBe(text);
		}
	});

	it('can be null where the schema allows it', async () => {
		const nullable = { sample: baseEntry.extend({ rate: z.number().nullable() }) };
		await setOverride(t.ctx(), 'sample', 'alpha', 'rate', null, nullable);
		expect((await get('alpha'))?.data.rate).toBeNull();
	});

	it('refuses a value that breaks the schema, and keeps what was there', async () => {
		await expect(override('alpha', 'rate', 'lots')).rejects.toMatchObject({
			code: 'invalid',
			fields: { rate: expect.any(String) as string }
		});
		for (const [field, value] of [
			['rate', undefined],
			['colour', 'green'],
			['__proto__', {}],
			['name', 'a\0b'],
			['name', 'a\ud800'],
			['na\0me', 'x'],
			['sources', [{ title: 'a\0', url: 'https://example.com' }]]
		] as const) {
			await expect(override('alpha', field, value)).rejects.toMatchObject({ code: 'invalid' });
		}
		expect((await get('alpha'))?.data).toMatchObject({ rate: 12, name: 'Alpha' });
	});

	it('cannot change the slug', async () => {
		await expect(override('alpha', 'slug', 'omega')).rejects.toMatchObject({ code: 'invalid' });
	});

	it('does not find an entry that is not there', async () => {
		await expect(override('nope', 'rate', 1)).rejects.toMatchObject({ code: 'not_found' });
		await expect(override('a\0', 'rate', 1)).rejects.toMatchObject({ code: 'invalid' });
		await expect(clearOverride(t.ctx(), 'sample', 'nope', 'rate')).rejects.toMatchObject({
			code: 'not_found'
		});
		expect(await get('nope')).toBeNull();
		expect(await get('a\0')).toBeNull();
	});
});

describe('user entries', () => {
	it('survives a load, and is never retired or flagged', async () => {
		const e = await createUserEntry(t.ctx(), 'sample', mine, registry);
		expect(e).toEqual({
			kind: 'sample',
			slug: 'mine',
			origin: 'user',
			retired: false,
			data: mine,
			overriddenFields: [],
			flaggedFields: []
		});
		expect(await load(v2)).toMatchObject({ loaded: 2, retired: 0 });
		expect(await get('mine')).toEqual(e);
	});

	it('cannot reuse a slug, whether bundled, retired or a user’s', async () => {
		await load(v3);
		await createUserEntry(t.ctx(), 'sample', mine, registry);
		for (const slug of ['alpha', 'beta', 'mine']) {
			await expect(
				createUserEntry(t.ctx(), 'sample', { ...mine, slug }, registry)
			).rejects.toMatchObject({ code: 'conflict' });
		}
	});

	it('has to fit the kind’s schema', async () => {
		for (const bad of [{ rate: 'lots' }, { sources: [] }, { name: 'a\0' }, { slug: 'No Good' }]) {
			await expect(
				createUserEntry(t.ctx(), 'sample', { ...mine, ...bad }, registry)
			).rejects.toMatchObject({ code: 'invalid' });
		}
		await expect(createUserEntry(t.ctx(), 'sample', mine)).rejects.toMatchObject({
			code: 'not_found'
		});
	});

	it('takes only a web address for a source link', async () => {
		for (const url of [
			'javascript:alert(1)',
			'data:text/html,x',
			'ftp://example.com/x',
			'//example.com'
		]) {
			const bad = [{ title: 'T', url }];
			await expect(
				createUserEntry(t.ctx(), 'sample', { ...mine, sources: bad }, registry)
			).rejects.toMatchObject({ code: 'invalid' });
			await expect(override('alpha', 'sources', bad)).rejects.toMatchObject({ code: 'invalid' });
		}
		const good = [{ title: 'Camellia', url: 'https://hgic.clemson.edu/factsheet/camellia/' }];
		const e = await createUserEntry(t.ctx(), 'sample', { ...mine, sources: good }, registry);
		expect(e.data.sources).toEqual(good);
		expect((await override('alpha', 'sources', good)).data.sources).toEqual(good);
	});

	it('takes no field the kind does not have', async () => {
		await expect(
			createUserEntry(t.ctx(), 'sample', { ...mine, notez: 'x' }, registry)
		).rejects.toMatchObject({
			code: 'invalid',
			message: expect.stringContaining('notez') as string
		});
		await expect(override('alpha', 'notez', 'x')).rejects.toMatchObject({
			code: 'invalid',
			message: expect.stringContaining('notez') as string
		});
		expect(await get('mine')).toBeNull();
		expect((await get('alpha'))?.overriddenFields).toEqual(['rate']);
	});

	it('refuses a slug or a name too long to keep', async () => {
		for (const long of [{ slug: 'a'.repeat(5000) }, { name: 'n'.repeat(121) }]) {
			await expect(
				createUserEntry(t.ctx(), 'sample', { ...mine, ...long }, registry)
			).rejects.toMatchObject({ code: 'invalid' });
		}
		await expect(override('alpha', 'name', 'n'.repeat(121))).rejects.toMatchObject({
			code: 'invalid'
		});
	});

	it('is not written for a kind that is not strict', async () => {
		const loose = { sample: baseEntry.extend({ rate: z.number(), more: z.object({}).optional() }) };
		await expect(createUserEntry(t.ctx(), 'sample', mine, loose)).rejects.toThrow(
			'not strict at more'
		);
		await expect(setOverride(t.ctx(), 'sample', 'alpha', 'rate', 1, loose)).rejects.toThrow(
			'not strict at more'
		);
		expect((await get('alpha'))?.data.rate).toBe(12);
	});

	it('cannot be overridden yet', async () => {
		await createUserEntry(t.ctx(), 'sample', mine, registry);
		await expect(override('mine', 'rate', 2)).rejects.toMatchObject({ code: 'invalid' });
	});

	it('is open to a member and to an API key', async () => {
		await createUserEntry(t.ctx(member), 'sample', mine, registry);
		await setOverride(t.ctx(apiKey), 'sample', 'alpha', 'rate', 13, registry);
		await clearOverride(t.ctx(member), 'sample', 'alpha', 'rate');
		expect((await listEntries(t.ctx(apiKey), 'sample')).length).toBe(3);
	});
});

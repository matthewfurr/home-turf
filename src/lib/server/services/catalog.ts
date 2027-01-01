/**
 * Reference data: entries bundled as files under `data/`, entries users add, and users' own values
 * for single fields of bundled ones. Open to every actor.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { unstorable } from '../../schemas/text';
import { scanDataDir, type FileProblem } from '../catalog/files';
import { kinds, kindSchema, type KindRegistry } from '../catalog/kinds';
import { AppError, type Ctx } from '../context';
import type { Db } from '../db/index';
import { catalogEntry, catalogOverride } from '../db/schema';
import { checkInput } from '../forms';

export type ResolvedEntry = {
	kind: string;
	slug: string;
	origin: 'bundled' | 'user';
	retired: boolean;
	data: Record<string, unknown>;
	overriddenFields: string[];
	flaggedFields: string[];
};

type EntryRow = typeof catalogEntry.$inferSelect;
type OverrideRow = typeof catalogOverride.$inferSelect;
type Queries = Pick<Db, 'select'>;

/** SHA-256 of the value as JSON with sorted keys. A field that is not there has a hash of its own. */
function hash(value: unknown): string {
	const json = JSON.stringify(value, (_key, child: unknown) =>
		child !== null && typeof child === 'object' && !Array.isArray(child)
			? Object.fromEntries(Object.entries(child).sort(([a], [b]) => (a < b ? -1 : 1)))
			: child
	) as string | undefined;
	return createHash('sha256')
		.update(json ?? '')
		.digest('hex');
}

function entryKey(kind: string, slug: string): string {
	return `${kind}/${slug}`;
}

function entryNotFound(): AppError {
	return new AppError('not_found', 'There is no such entry.');
}

function schemaFor(registry: KindRegistry, kind: string) {
	const schema = kindSchema(registry, kind);
	if (!schema) throw new AppError('not_found', 'There is no such kind of data.');
	return schema;
}

function checkStorable(value: unknown): void {
	const problem = unstorable(value);
	if (problem) throw new AppError('invalid', problem);
}

function resolve(entry: EntryRow, overrides: OverrideRow[]): ResolvedEntry {
	const own = overrides
		.filter((o) => o.slug === entry.slug)
		.sort((a, b) => (a.field < b.field ? -1 : 1));
	return {
		kind: entry.kind,
		slug: entry.slug,
		origin: entry.origin,
		retired: entry.retiredAt !== null,
		data: { ...entry.data, ...Object.fromEntries(own.map((o) => [o.field, o.value])) },
		overriddenFields: own.map((o) => o.field),
		flaggedFields: own.filter((o) => o.flaggedAt !== null).map((o) => o.field)
	};
}

function selectEntry(db: Queries, kind: string, slug: string) {
	return db
		.select()
		.from(catalogEntry)
		.where(and(eq(catalogEntry.kind, kind), eq(catalogEntry.slug, slug)));
}

function selectOverrides(db: Queries, kind: string, slug: string) {
	return db
		.select()
		.from(catalogOverride)
		.where(and(eq(catalogOverride.kind, kind), eq(catalogOverride.slug, slug)));
}

/**
 * Brings the table in line with the files, in one transaction. The counts say how things stand
 * afterwards, so loading the same files again gives the same ones. With no folder at all, nothing
 * changes: that is a wrong path or a broken install, not every entry removed.
 */
export async function loadCatalog(
	db: Db,
	opts: { dir: string; registry: KindRegistry; now: Date }
): Promise<{ loaded: number; retired: number; flagged: number; problems: FileProblem[] }> {
	const missing = !existsSync(opts.dir);
	if (missing) {
		console.warn(`Data folder not found at ${opts.dir}. No reference data was loaded or retired.`);
	}
	const { entries, problems, unread } = await scanDataDir(opts.dir, opts.registry);

	// A file that is there but cannot be used keeps its entry from being retired.
	const isUnread = (kind: string, slug: string) =>
		missing || unread.has('.') || unread.has(kind) || unread.has(entryKey(kind, slug));

	return db.transaction(async (tx) => {
		const stored = new Map(
			(await tx.select().from(catalogEntry).for('update')).map((row) => [
				entryKey(row.kind, row.slug),
				row
			])
		);

		let loaded = 0;
		const slugTaken = (kind: string, slug: string) =>
			problems.push({
				file: `${kind}/${slug}.yaml`,
				message: 'Skipped: an entry a user added has this slug.'
			});
		for (const { kind, slug, data } of entries) {
			const row = stored.get(entryKey(kind, slug));
			if (row?.origin === 'user') {
				slugTaken(kind, slug);
				continue;
			}
			const contentHash = hash(data);
			if (row && row.contentHash === contentHash && row.retiredAt === null) {
				loaded += 1;
				continue;
			}
			const written = await tx
				.insert(catalogEntry)
				.values({ kind, slug, origin: 'bundled', data, contentHash })
				.onConflictDoUpdate({
					target: [catalogEntry.kind, catalogEntry.slug],
					set: { data, contentHash, retiredAt: null },
					// A user may have added one since the rows were read.
					setWhere: eq(catalogEntry.origin, 'bundled')
				})
				.returning({ slug: catalogEntry.slug });
			if (written.length > 0) loaded += 1;
			else slugTaken(kind, slug);
		}

		const inFiles = new Set(entries.map((e) => entryKey(e.kind, e.slug)));
		for (const [key, { kind, slug, origin }] of stored) {
			if (origin !== 'bundled' || inFiles.has(key) || isUnread(kind, slug)) continue;
			await tx
				.update(catalogEntry)
				.set({ retiredAt: opts.now })
				.where(
					and(
						eq(catalogEntry.kind, kind),
						eq(catalogEntry.slug, slug),
						isNull(catalogEntry.retiredAt)
					)
				);
		}

		const overrides = await tx
			.select({ override: catalogOverride, data: catalogEntry.data })
			.from(catalogOverride)
			.innerJoin(
				catalogEntry,
				and(
					eq(catalogEntry.kind, catalogOverride.kind),
					eq(catalogEntry.slug, catalogOverride.slug)
				)
			);
		let flagged = 0;
		for (const { override, data } of overrides) {
			const changed = hash(data[override.field]) !== override.baseHash;
			if (changed) flagged += 1;
			if (changed === (override.flaggedAt !== null)) continue;
			await tx
				.update(catalogOverride)
				.set({ flaggedAt: changed ? opts.now : null })
				.where(
					and(
						eq(catalogOverride.kind, override.kind),
						eq(catalogOverride.slug, override.slug),
						eq(catalogOverride.field, override.field)
					)
				);
		}

		const retired = await tx.$count(catalogEntry, sql`${catalogEntry.retiredAt} is not null`);
		return { loaded, retired, flagged, problems };
	});
}

/** A retired entry is still found. */
export async function getEntry(
	ctx: Ctx,
	kind: string,
	slug: string
): Promise<ResolvedEntry | null> {
	if (unstorable([kind, slug])) return null;
	const [entry] = await selectEntry(ctx.db, kind, slug);
	if (!entry) return null;
	return resolve(entry, await selectOverrides(ctx.db, kind, slug));
}

/** By slug. Retired entries are left out unless asked for. */
export async function listEntries(
	ctx: Ctx,
	kind: string,
	opts?: { includeRetired?: boolean }
): Promise<ResolvedEntry[]> {
	if (unstorable(kind)) return [];
	const entries = await ctx.db
		.select()
		.from(catalogEntry)
		.where(
			and(
				eq(catalogEntry.kind, kind),
				opts?.includeRetired ? undefined : isNull(catalogEntry.retiredAt)
			)
		)
		.orderBy(asc(catalogEntry.slug));
	const overrides = await ctx.db
		.select()
		.from(catalogOverride)
		.where(eq(catalogOverride.kind, kind));
	return entries.map((entry) => resolve(entry, overrides));
}

export async function createUserEntry(
	ctx: Ctx,
	kind: string,
	data: Record<string, unknown>,
	registry: KindRegistry = kinds
): Promise<ResolvedEntry> {
	const schema = schemaFor(registry, kind);
	checkStorable(data);
	const checked = checkInput(schema, data) as Record<string, unknown> & { slug: string };
	const [row] = await ctx.db
		.insert(catalogEntry)
		.values({ kind, slug: checked.slug, origin: 'user', data: checked, contentHash: hash(checked) })
		.onConflictDoNothing()
		.returning();
	if (!row) throw new AppError('conflict', 'There is already an entry with this slug.');
	return resolve(row, []);
}

/** The whole entry, with every override applied, still has to fit its kind. */
export async function setOverride(
	ctx: Ctx,
	kind: string,
	slug: string,
	field: string,
	value: unknown,
	registry: KindRegistry = kinds
): Promise<ResolvedEntry> {
	checkStorable([kind, slug, field, value]);
	if (value === undefined) throw new AppError('invalid', 'Give a value, or clear the override.');
	if (field === 'slug') throw new AppError('invalid', 'The slug cannot be changed.');

	return ctx.db.transaction(async (tx) => {
		// Locked, so that a load or another override cannot change what is being checked.
		const [entry] = await selectEntry(tx, kind, slug).for('update');
		if (!entry) throw entryNotFound();
		if (entry.origin === 'user') {
			throw new AppError('invalid', 'An entry you added cannot be overridden.');
		}

		const current = resolve(entry, await selectOverrides(tx, kind, slug));
		const checked = checkInput(schemaFor(registry, kind), {
			...current.data,
			[field]: value
		}) as Record<string, unknown>;
		// Zod passes over a key named __proto__, even in a strict object.
		if (!Object.hasOwn(checked, field)) {
			throw new AppError('invalid', 'This kind of data has no such field.');
		}

		const set = {
			// A JSON null, which Drizzle would otherwise send as SQL's.
			value: checked[field] === null ? sql`'null'::jsonb` : checked[field],
			baseHash: hash(entry.data[field]),
			flaggedAt: null
		};
		await tx
			.insert(catalogOverride)
			.values({ kind, slug, field, ...set })
			.onConflictDoUpdate({
				target: [catalogOverride.kind, catalogOverride.slug, catalogOverride.field],
				set
			});
		return resolve(entry, await selectOverrides(tx, kind, slug));
	});
}

export async function clearOverride(
	ctx: Ctx,
	kind: string,
	slug: string,
	field: string
): Promise<ResolvedEntry> {
	checkStorable([kind, slug, field]);
	const [entry] = await selectEntry(ctx.db, kind, slug);
	if (!entry) throw entryNotFound();
	await ctx.db
		.delete(catalogOverride)
		.where(
			and(
				eq(catalogOverride.kind, kind),
				eq(catalogOverride.slug, slug),
				eq(catalogOverride.field, field)
			)
		);
	return resolve(entry, await selectOverrides(ctx.db, kind, slug));
}

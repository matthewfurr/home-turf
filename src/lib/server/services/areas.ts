import { randomUUID } from 'node:crypto';
import { asc, eq, isNull, sql } from 'drizzle-orm';
import { areaInput, areaKinds, areaPatch } from '../../schemas/areas';
import { isStorableText } from '../../schemas/text';
import { AppError, type Ctx } from '../context';
import { area } from '../db/schema';
import { checkInput } from '../forms';

export type AreaKind = (typeof areaKinds)[number];
export type Area = {
	id: string;
	name: string;
	kind: AreaKind;
	notes: string;
	archivedAt: Date | null;
};

function areaNotFound(): AppError {
	return new AppError('not_found', 'There is no such area.');
}

/** An id the database cannot hold names no area, and asking it would only fail. */
function checkAreaId(id: string): void {
	if (!isStorableText(id)) throw areaNotFound();
}

export async function getArea(ctx: Ctx, id: string): Promise<Area> {
	checkAreaId(id);
	const [row] = await ctx.db.select().from(area).where(eq(area.id, id));
	if (!row) throw areaNotFound();
	return row;
}

/** By name. Archived areas are left out unless asked for. */
export async function listAreas(ctx: Ctx, opts?: { includeArchived?: boolean }): Promise<Area[]> {
	return ctx.db
		.select()
		.from(area)
		.where(opts?.includeArchived ? undefined : isNull(area.archivedAt))
		.orderBy(asc(area.name), asc(area.id));
}

export async function createArea(
	ctx: Ctx,
	input: { name: string; kind: AreaKind; notes?: string }
): Promise<Area> {
	const { name, kind, notes = '' } = checkInput(areaInput, input);
	const [row] = await ctx.db
		.insert(area)
		.values({ id: randomUUID(), name, kind, notes })
		.returning();
	return row;
}

export async function updateArea(
	ctx: Ctx,
	id: string,
	patch: Partial<{ name: string; kind: AreaKind; notes: string }>
): Promise<Area> {
	const changes = checkInput(areaPatch, patch);
	checkAreaId(id);
	// An update has to set something.
	if (Object.values(changes).every((value) => value === undefined)) return getArea(ctx, id);
	const [row] = await ctx.db.update(area).set(changes).where(eq(area.id, id)).returning();
	if (!row) throw areaNotFound();
	return row;
}

/** Takes an area out of use. Its events stay. Archiving it again changes nothing. */
export async function archiveArea(ctx: Ctx, id: string): Promise<void> {
	checkAreaId(id);
	const [row] = await ctx.db
		.update(area)
		.set({ archivedAt: sql`coalesce(${area.archivedAt}, ${ctx.now.toISOString()})` })
		.where(eq(area.id, id))
		.returning({ id: area.id });
	if (!row) throw areaNotFound();
}

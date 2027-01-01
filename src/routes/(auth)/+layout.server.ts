import { db } from '#lib/server/db/index.ts';
import { yardToday } from '#lib/server/services/yard.ts';
import { patternForDate } from '#lib/shell/lawn-pattern.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async () => {
	// Nobody need be signed in here, so the app itself asks what day it is in the yard.
	const ctx = { db, actor: { type: 'system' } as const, now: new Date() };
	return { lawnPattern: patternForDate(await yardToday(ctx)) };
};

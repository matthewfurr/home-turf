import { json } from '@sveltejs/kit';
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	try {
		await db.execute(sql`select 1`);
	} catch (error) {
		console.error('Health check failed:', error);
		return json({ ok: false }, { status: 503 });
	}
	return json({ ok: true });
};

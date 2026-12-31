import { redirect } from '@sveltejs/kit';
import { getAuth } from '#lib/server/auth/auth.ts';
import { db } from '#lib/server/db/index.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	await getAuth(db).api.signOut({ headers: request.headers });
	redirect(303, '/login');
};

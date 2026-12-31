import { redirect } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { building } from '$app/env';
import { getAuth } from '#lib/server/auth/auth.ts';
import { setClientAddress } from '#lib/server/auth/client-address.ts';
import type { Actor } from '#lib/server/context.ts';
import { db } from '#lib/server/db/index.ts';
import { migrate } from '#lib/server/db/migrate.ts';
import { anyUser } from '#lib/server/services/accounts.ts';

export const init: ServerInit = async () => {
	if (building) return;
	getAuth(db); // Throws if the secret or origin is missing, so the server does not start.
	await migrate(db);
};

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.actor = null;
	// A health check has to answer even when the session cannot be read.
	if (building || event.route.id === '/healthz') return resolve(event);

	setClientAddress(event.request.headers, () => event.getClientAddress());

	return svelteKitHandler({
		auth: getAuth(db),
		event,
		building,
		// Everything but Better Auth's own endpoints comes through here.
		resolve: async () => {
			event.locals.actor = await readActor(event.request.headers);
			const destination = await guard(event.route.id, event.locals.actor);
			if (destination) redirect(303, destination);
			return resolve(event);
		}
	});
};

async function readActor(headers: Headers): Promise<Actor | null> {
	const session = await getAuth(db).api.getSession({ headers });
	if (!session) return null;
	const { id, name, role } = session.user;
	return { type: 'user', id, name, role };
}

// Users are never all deleted (the owner cannot be removed), so once seen there is no need to ask.
let seenUser = false;

/** Where a request has to go instead, if it may not have the route it asked for. */
async function guard(routeId: string | null, actor: Actor | null): Promise<string | undefined> {
	const isSetup = routeId === '/(auth)/setup';
	const isLogin = routeId === '/(auth)/login';

	if (actor) return isSetup || isLogin ? '/week' : undefined;
	seenUser ||= await anyUser(db);
	if (!seenUser) return isSetup ? undefined : '/setup';
	if (isSetup) return '/login';

	// Routes are closed unless they are in (auth). An address with no route gets its 404.
	const isOpen = routeId === null || routeId.startsWith('/(auth)/');
	return isOpen ? undefined : '/login';
}

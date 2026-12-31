import path from 'node:path';
import { redirect } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { building } from '$app/env';
import { getAuth } from '#lib/server/auth/auth.ts';
import { setClientAddress } from '#lib/server/auth/client-address.ts';
import { kinds } from '#lib/server/catalog/kinds.ts';
import type { Actor } from '#lib/server/context.ts';
import { closeDb, db } from '#lib/server/db/index.ts';
import { migrate } from '#lib/server/db/migrate.ts';
import { startJobs } from '#lib/server/jobs/index.ts';
import { anyUser } from '#lib/server/services/accounts.ts';
import { loadCatalog } from '#lib/server/services/catalog.ts';
import { getYard } from '#lib/server/services/yard.ts';

export const init: ServerInit = async () => {
	if (building) return;
	getAuth(db); // Throws if the secret or origin is missing, so the server does not start.
	await migrate(db);
	await loadBundledData();
	if (!process.env.VITEST) startBackgroundJobs();
};

/** A bad file is logged and passed over: it does not stop the server. */
async function loadBundledData(): Promise<void> {
	const dir = path.resolve(process.cwd(), 'data');
	const { problems } = await loadCatalog(db, { dir, registry: kinds });
	for (const { file, message } of problems) console.error(`data/${file}: ${message}`);
}

/** Not waited for: the app serves without the jobs, while they start and if they cannot. */
function startBackgroundJobs(): void {
	const started = startJobs(db);
	started.catch((error) => console.error('Background jobs did not start:', error));
	// Emitted by the built server once it has closed, on SIGTERM or SIGINT.
	process.once('sveltekit:shutdown', () => void shutDown(started));
}

/** Lets go of the database, so that the process ends. */
async function shutDown(started: ReturnType<typeof startJobs>): Promise<void> {
	const jobs = await started.catch(() => undefined); // Logged already.
	await jobs?.stop().catch((error) => console.error('Stopping the jobs failed:', error));
	// Last: a job that is finishing still needs it.
	await closeDb().catch((error) => console.error('Closing the database failed:', error));
}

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

// Users are never all deleted (the owner cannot be removed), and the yard profile is never deleted,
// so once either has been seen there is no need to ask.
let seenUser = false;
let seenYard = false;

/** Where a request has to go instead, if it may not have the route it asked for. */
async function guard(routeId: string | null, actor: Actor | null): Promise<string | undefined> {
	const isSetup = routeId === '/(auth)/setup';
	const isYardSetup = routeId === '/(auth)/setup/yard';
	const isLogin = routeId === '/(auth)/login';

	if (actor) {
		// An address with no route gets its 404, and signing out is always allowed.
		if (routeId === null || routeId === '/(app)/logout') return undefined;
		// The setup page asks every time: it is rarely opened, and the answer decides what it may do.
		if (isYardSetup) return (await hasYard(actor)) ? '/week' : undefined;
		seenYard ||= await hasYard(actor);
		if (!seenYard) return '/setup/yard';
		return isSetup || isLogin ? '/week' : undefined;
	}
	seenUser ||= await anyUser(db);
	if (!seenUser) return isSetup ? undefined : '/setup';
	if (isSetup) return '/login';

	// Routes are closed unless they are in (auth), where the yard step alone needs a sign-in.
	const isOpen = routeId === null || (routeId.startsWith('/(auth)/') && !isYardSetup);
	return isOpen ? undefined : '/login';
}

async function hasYard(actor: Actor): Promise<boolean> {
	return (await getYard({ db, actor, now: new Date() })) !== null;
}

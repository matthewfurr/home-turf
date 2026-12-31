import { sveltekitCookies } from 'better-auth/svelte-kit';
import { getRequestEvent } from '$app/server';
import type { Db } from '../db/index';
import { createAuth, type Auth } from './core';

const instances = new WeakMap<Db, Auth>();

/** The app's auth instance for a database. Its server API sets cookies on the current request. */
export function getAuth(db: Db): Auth {
	let auth = instances.get(db);
	if (!auth) {
		// The cookies plugin must come last: it copies the cookies the others set.
		auth = createAuth(db, [sveltekitCookies(getRequestEvent)]);
		instances.set(db, auth);
	}
	return auth;
}

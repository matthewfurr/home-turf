import type { ServerInit } from '@sveltejs/kit/hooks';
import { building } from '$app/env';
import { db } from '#lib/server/db/index.ts';
import { migrate } from '#lib/server/db/migrate.ts';

export const init: ServerInit = async () => {
	if (!building) await migrate(db);
};

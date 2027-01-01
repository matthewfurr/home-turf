import { DrizzleQueryError } from 'drizzle-orm';

/**
 * What names a Postgres failure, and nothing that quotes a row: `detail` can, and so can the message
 * of a data error (class 22). It is an Error because SvelteKit's handler follows `cause` only
 * through errors, and would print anything else as "[object Object]".
 */
function safeCause(cause: unknown): Error {
	const raw = (cause ?? {}) as Record<string, unknown>;
	const code = typeof raw.code === 'string' ? raw.code : undefined;
	const table = typeof raw.table_name === 'string' ? raw.table_name : undefined;
	const constraint = typeof raw.constraint_name === 'string' ? raw.constraint_name : undefined;
	const message =
		typeof raw.message !== 'string'
			? 'Query failed'
			: code?.startsWith('22')
				? 'Postgres refused a value'
				: raw.message;

	const names = Object.entries({ code, table, constraint })
		.filter(([, value]) => value)
		.map(([name, value]) => `${name} ${value}`)
		.join(', ');
	const error = new Error(names ? `${message} (${names})` : message);
	return Object.assign(error, { code, table, constraint });
}

/** An error as it may be logged: without the values of the query that failed. */
export function withoutValues(error: unknown): unknown {
	if (!(error instanceof DrizzleQueryError)) return error;
	return new Error(`Failed query: ${error.query}`, { cause: safeCause(error.cause) });
}

/**
 * Drizzle puts a failed query's values in its error, and for Better Auth's queries those include
 * session tokens and password hashes. Better Auth, its router and SvelteKit all log such errors, so
 * the values are taken out here, where the queries are made.
 *
 * The methods are replaced on the adapter itself because Better Auth looks its schema check up by
 * the adapter's identity.
 */
export function hideQueryValues<T extends object>(adapter: T): T {
	const methods = adapter as Record<string, unknown>;
	for (const [name, method] of Object.entries(methods)) {
		if (typeof method !== 'function') continue;
		methods[name] = (...args: unknown[]): unknown => {
			const result: unknown = Reflect.apply(method, adapter, args);
			if (!(result instanceof Promise)) return result;
			return result.catch((error: unknown) => {
				throw withoutValues(error);
			});
		};
	}
	return adapter;
}

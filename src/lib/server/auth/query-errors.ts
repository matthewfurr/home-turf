import { DrizzleQueryError } from 'drizzle-orm';

/** What names a Postgres failure. Its other parts, such as `detail`, can quote row values. */
function describe(cause: unknown) {
	const { code, message, table_name, constraint_name } = (cause ?? {}) as Record<string, unknown>;
	return { code, message, table: table_name, constraint: constraint_name };
}

function withoutValues(error: unknown): unknown {
	if (!(error instanceof DrizzleQueryError)) return error;
	return new Error(`Failed query: ${error.query}`, { cause: describe(error.cause) });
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

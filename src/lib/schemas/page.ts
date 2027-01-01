import { z } from 'zod';

/** Which part of a list to read. Without either, a service gives the whole of it. */
export const slice = {
	limit: z.int().min(1).optional(),
	offset: z.int().min(0).optional()
};

export const DEFAULT_LIMIT = 200;
export const MAX_LIMIT = 1000;

const limitMessage = `Use a whole number from 1 to ${MAX_LIMIT}.`;
const offsetMessage = 'Use a whole number from 0.';

/** A count as a query string holds it: digits only, so that an empty one is not read as zero. */
function count(message: string, number: z.ZodType<number, number>) {
	return z.string().regex(/^\d+$/, message).transform(Number).pipe(number);
}

/** `limit` and `offset` of an API list, which is always bounded. */
export const pageQuery = z.object({
	limit: count(
		limitMessage,
		z.int(limitMessage).min(1, limitMessage).max(MAX_LIMIT, limitMessage)
	).default(DEFAULT_LIMIT),
	offset: count(offsetMessage, z.int(offsetMessage)).default(0)
});

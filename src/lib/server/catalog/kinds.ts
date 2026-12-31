// The kinds of reference data. Each has a folder under `data/` and a schema that extends baseEntry.
import { z } from 'zod';
import { webAddress } from '../../schemas/url';

/**
 * What every entry has, whatever its kind. A field a schema does not know is an error, so a kind
 * extends this, and makes any object it nests strict too.
 */
export const baseEntry = z.strictObject({
	slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
	name: z.string().min(1),
	sources: z.array(z.strictObject({ title: z.string().min(1), url: webAddress })).min(1),
	zones: z.array(z.string()).optional(),
	art: z.string().optional()
});

export type KindRegistry = Record<string, z.ZodObject<z.ZodRawShape, z.core.$strict>>;

/** None yet: the Lawn project adds the first. */
export const kinds: KindRegistry = {};

// The kinds of reference data. Each has a folder under `data/` and a schema that extends baseEntry.
import { z } from 'zod';

/** What every entry has, whatever its kind. */
export const baseEntry = z.object({
	slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
	name: z.string().min(1),
	sources: z.array(z.object({ title: z.string().min(1), url: z.url() })).min(1),
	zones: z.array(z.string()).optional(),
	art: z.string().optional()
});

export type KindRegistry = Record<string, z.ZodType>;

/** None yet: the Lawn project adds the first. */
export const kinds: KindRegistry = {};

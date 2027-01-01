// The kinds of reference data. Each has a folder under `data/` and a schema that extends baseEntry.
import { z } from 'zod';
import { text } from '../../schemas/text';
import { webAddress } from '../../schemas/url';

/**
 * What every entry has, whatever its kind. A field a schema does not know is an error, so a kind
 * extends this, and any object it nests is strict too: `kindSchema` refuses it otherwise.
 */
export const baseEntry = z.strictObject({
	slug: z
		.string()
		.max(80)
		.regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
	name: text().min(1).max(120),
	sources: z.array(z.strictObject({ title: text().min(1), url: webAddress })).min(1),
	zones: z.array(text()).optional(),
	art: text().optional()
});

export type KindRegistry = Record<string, z.ZodType>;

/** None yet: the Lawn project adds the first. */
export const kinds: KindRegistry = {};

/**
 * Where a schema has an object that would drop or keep a field it does not know, if anywhere. The
 * types cannot say this (strict and stripping objects have the same one), so it is read from the
 * schema itself.
 */
function looseAt(schema: z.core.$ZodType, at: string, seen: Set<object>): string | undefined {
	if (seen.has(schema)) return undefined;
	seen.add(schema);

	const def = schema._zod.def as z.core.$ZodTypeDef & Record<string, unknown>;
	const inside: [unknown, string][] = [];
	if (def.type === 'object') {
		const { catchall, shape } = def as unknown as z.core.$ZodObjectDef;
		if (catchall?._zod.def.type !== 'never') return at || 'the entry';
		for (const [key, field] of Object.entries(shape)) {
			inside.push([field, at ? `${at}.${key}` : key]);
		}
	} else if (def.type === 'lazy') {
		inside.push([(def as unknown as z.core.$ZodLazyDef).getter(), at]);
	} else {
		// Whatever else holds schemas: wrappers, unions, pipes, arrays, records and the like.
		for (const [name, value] of Object.entries(def)) {
			const many = ['element', 'items', 'rest', 'valueType'].includes(name) ? `${at}[]` : at;
			for (const child of [value].flat()) inside.push([child, many]);
		}
	}

	for (const [child, path] of inside) {
		if (child === null || typeof child !== 'object' || !('_zod' in child)) continue;
		const found = looseAt(child as z.core.$ZodType, path, seen);
		if (found) return found;
	}
	return undefined;
}

/**
 * The schema of a kind, or nothing if there is no such kind. Every use of a registry goes through
 * here, so that a kind which is not strict at every depth is never used.
 */
export function kindSchema(registry: KindRegistry, kind: string): z.ZodType | undefined {
	if (!Object.hasOwn(registry, kind)) return undefined;
	const schema = registry[kind];
	const at = looseAt(schema, '', new Set());
	if (at) {
		throw new Error(`Kind "${kind}" is not strict at ${at}: unknown fields would not be reported.`);
	}
	return schema;
}

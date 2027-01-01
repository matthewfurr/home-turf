import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { baseEntry, kinds, kindSchema, type KindRegistry } from './kinds';

const use = (schema: z.ZodType) => () => kindSchema({ a: schema }, 'a');
const extra = (field: z.ZodType) => baseEntry.extend({ extra: field });
const loose = z.object({ x: z.string() });

describe('kindSchema', () => {
	it('gives a strict kind, and nothing for a kind that is not there', () => {
		const registry: KindRegistry = { a: baseEntry };
		expect(kindSchema(registry, 'a')).toBe(baseEntry);
		expect(kindSchema(registry, 'b')).toBeUndefined();
		expect(kindSchema(registry, 'constructor')).toBeUndefined();
	});

	it('refuses a kind that is not strict', () => {
		for (const schema of [
			baseEntry.strip(),
			baseEntry.loose(),
			z.object({ slug: z.string() }),
			baseEntry.catchall(z.string())
		]) {
			expect(use(schema)).toThrow('Kind "a" is not strict at the entry');
		}
	});

	it('refuses a nested object that is not strict, and says where', () => {
		const cases: [z.ZodType, string][] = [
			[loose, 'extra'],
			[loose.optional(), 'extra'],
			[loose.nullable().default(null), 'extra'],
			[z.array(loose), 'extra[]'],
			[z.record(z.string(), loose), 'extra[]'],
			[z.tuple([loose]), 'extra[]'],
			[z.union([z.string(), loose]), 'extra'],
			[z.lazy(() => loose), 'extra'],
			[z.string().transform(Number).pipe(z.number()).or(loose), 'extra'],
			[z.preprocess((value) => value, loose), 'extra'],
			[z.strictObject({ deeper: z.array(loose) }), 'extra.deeper[]']
		];
		for (const [field, at] of cases) {
			expect(use(extra(field))).toThrow(`not strict at ${at}:`);
		}
	});

	it('takes strict objects at any depth, a schema that refers to itself included', () => {
		const node: z.ZodType = z.strictObject({
			get children() {
				return z.array(node).optional();
			}
		});
		expect(use(extra(node))).not.toThrow();
	});

	it('accepts every registered kind', () => {
		expect(() => Object.keys(kinds).map((kind) => kindSchema(kinds, kind))).not.toThrow();
	});
});

describe('baseEntry', () => {
	const entry = {
		slug: 'a',
		name: 'A',
		sources: [{ title: 'T', url: 'https://example.com' }]
	};

	it('limits the length of a slug and a name', () => {
		const fits = { ...entry, slug: 'a'.repeat(80), name: 'n'.repeat(120) };
		expect(baseEntry.safeParse(fits).success).toBe(true);
		expect(baseEntry.safeParse({ ...entry, slug: 'a'.repeat(81) }).success).toBe(false);
		expect(baseEntry.safeParse({ ...entry, name: 'n'.repeat(121) }).success).toBe(false);
	});
});

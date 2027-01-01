/** A module that exists only for tests: the foundation ships none. */
import { z } from 'zod';
import type { Rule } from '../../engine/types';
import { text } from '../../schemas/text';
import type { LineChange, ModuleRegistry } from '../engine/modules';

const payload = z.strictObject({
	label: text(),
	subjects: z.array(text()).min(1),
	tags: z.array(text()).default([]),
	adds: z.array(z.strictObject({ measure: text(), amount: z.number() })).default([])
});

/**
 * A registry holding the one module, 'test', and the line changes it has been told of. `pairs` says
 * every two items are worth an answer, and `failOn` makes it fail when told of that kind of change.
 */
export function testModule(
	opts: { rules?: Rule[]; pairs?: boolean; failOn?: LineChange['kind'] } = {}
): { registry: ModuleRegistry; changes: LineChange[] } {
	const changes: LineChange[] = [];
	const registry: ModuleRegistry = {
		test: {
			id: 'test',
			payload,
			describe: (_ctx, value) =>
				Promise.resolve(value).then((sent) => {
					const { label, subjects, tags, adds } = payload.parse(sent);
					const contributions = subjects.flatMap((subject) =>
						adds.map((add) => ({ ...add, subject }))
					);
					return { label, subjects, tags, contributions };
				}),
			rules: () => Promise.resolve(opts.rules ?? []),
			...(opts.pairs && { pairs: () => true }),
			stepTitle: (step) => `Test: ${step.title}`,
			stepSource: () => Promise.resolve('https://example.com/source'),
			occurrenceHref: (o) => `/test/${o.occurrenceId}`,
			onLine: (_ctx, change) => {
				if (change.kind === opts.failOn) {
					return Promise.reject(new Error(`The test module fails on "${change.kind}".`));
				}
				changes.push(change);
				return Promise.resolve();
			}
		}
	};
	return { registry, changes };
}

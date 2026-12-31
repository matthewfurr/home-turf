// A kind that exists only for tests: the foundation has no real ones.
import { z } from 'zod';
import { baseEntry, type KindRegistry } from '../../../catalog/kinds';

export const registry: KindRegistry = {
	sample: baseEntry.extend({ rate: z.number(), notes: z.string().optional() })
};

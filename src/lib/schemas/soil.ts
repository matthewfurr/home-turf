import { z } from 'zod';
import { plainDate } from './dates';
import { pageQuery, slice } from './page';

export const soilRange = z.object({ from: plainDate, to: plainDate, ...slice });
export const soilListQuery = soilRange.extend(pageQuery.shape);

export const MAX_AGRO_KEY = 100;
/** An Agromonitoring key as typed. A blank one means no key. */
export const agroKeyInput = z
	.string()
	.trim()
	.max(MAX_AGRO_KEY, `Use ${MAX_AGRO_KEY} characters or fewer.`);

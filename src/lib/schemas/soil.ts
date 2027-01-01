import { z } from 'zod';
import { plainDate } from './dates';
import { pageQuery, slice } from './page';

export const soilRange = z.object({ from: plainDate, to: plainDate, ...slice });
export const soilListQuery = soilRange.extend(pageQuery.shape);

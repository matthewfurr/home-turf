import { z } from 'zod';
import { plainDate } from './dates';
import { pageQuery, slice } from './page';

export const rainRange = z.object({ from: plainDate, to: plainDate, ...slice });
export const rainListQuery = rainRange.extend(pageQuery.shape);

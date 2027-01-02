import { completion } from './tasks';

/** What may be said of a line that is done: the same as of a task. */
export const lineDone = completion;

export const lineCorrection = completion.refine(
	({ on, details }) => on !== undefined || details !== undefined,
	'Give a day, or the details to change.'
);

import { z } from 'zod';

const message = 'Enter a date, like 2027-03-20.';

/** Rejects dates that do not exist: a Date rolls 30 February over into March. */
function isPlainDate(value: string): boolean {
	// Postgres has no year 0.
	if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	const date = new Date(`${value}T00:00:00Z`);
	return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** A calendar date, 'YYYY-MM-DD'. */
export const plainDate = z.string(message).refine(isPlainDate, message);

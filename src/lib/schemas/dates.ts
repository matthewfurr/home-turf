import { z } from 'zod';

const message = 'Enter a date, like 2027-03-20.';

/** Rejects dates that do not exist: a Date rolls 30 February over into March. */
function isPlainDate(value: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	// Far outside these, working out a due date can leave the four-digit years.
	const year = Number(value.slice(0, 4));
	if (year < 1900 || year > 2200) return false;
	const date = new Date(`${value}T00:00:00Z`);
	return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** A calendar date, 'YYYY-MM-DD', from 1900 to 2200. */
export const plainDate = z.string(message).refine(isPlainDate, message);

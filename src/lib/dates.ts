/** A calendar date, 'YYYY-MM-DD', with no time of day. */
export type PlainDate = string;

const MS_PER_DAY = 86_400_000;

function toUtcMidnight(d: PlainDate): number {
	return Date.parse(`${d}T00:00:00Z`);
}

export function addDays(d: PlainDate, n: number): PlainDate {
	return new Date(toUtcMidnight(d) + n * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Whole days from `a` to `b`. */
export function diffDays(a: PlainDate, b: PlainDate): number {
	return (toUtcMidnight(b) - toUtcMidnight(a)) / MS_PER_DAY;
}

/** The calendar date it is at `now` in the given IANA time zone. */
export function todayInZone(now: Date, timeZone: string): PlainDate {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).formatToParts(now);
	const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)!.value;
	return `${part('year')}-${part('month')}-${part('day')}`;
}

/** Puts an 'MM-DD' into a year. 29 February becomes 28 February outside leap years. */
export function monthDayInYear(monthDay: string, year: number): PlainDate {
	const date = `${year}-${monthDay}`;
	const isLeapYear = new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1;
	return monthDay === '02-29' && !isLeapYear ? `${year}-02-28` : date;
}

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

const shortDate = new Intl.DateTimeFormat('en-US', {
	month: 'short',
	day: 'numeric',
	timeZone: 'UTC'
});
const shortDateWithYear = new Intl.DateTimeFormat('en-US', {
	dateStyle: 'medium',
	timeZone: 'UTC'
});

/** 'Mar 14', or 'Mar 14, 2028' when that is not the year it is now. */
export function formatDate(d: PlainDate, today: PlainDate): string {
	const format = d.slice(0, 4) === today.slice(0, 4) ? shortDate : shortDateWithYear;
	return format.format(toUtcMidnight(d));
}

const longDate = new Intl.DateTimeFormat('en-US', {
	weekday: 'long',
	month: 'long',
	day: 'numeric',
	timeZone: 'UTC'
});
const longDateWithYear = new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeZone: 'UTC' });

/** 'Sunday, March 14', or 'Tuesday, March 14, 2028' when that is not the year it is now. */
export function formatLongDate(d: PlainDate, today: PlainDate): string {
	const format = d.slice(0, 4) === today.slice(0, 4) ? longDate : longDateWithYear;
	return format.format(toUtcMidnight(d));
}

const monthAndYear = new Intl.DateTimeFormat('en-US', {
	month: 'long',
	year: 'numeric',
	timeZone: 'UTC'
});

/** 'March 2027', from 'YYYY-MM'. */
export function formatMonth(month: string): string {
	return monthAndYear.format(toUtcMidnight(`${month}-01`));
}

/** 'Mar 14 to Mar 20', or the one date when both are the same. A year they share is given once. */
export function formatDateRange(start: PlainDate, end: PlainDate, today: PlainDate): string {
	if (start === end) return formatDate(start, today);
	const first = start.slice(0, 4) === end.slice(0, 4) ? start : today;
	return `${formatDate(start, first)} to ${formatDate(end, today)}`;
}

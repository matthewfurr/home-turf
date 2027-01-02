import { addDays, monthDayInYear, type PlainDate } from '../dates';

export type DayValue = { date: PlainDate; value: number };
export type Watch = { measure: string; direction: 'rises' | 'falls'; value: number };

// Three days keeps one warm afternoon from counting.
const DAYS_RUNNING = 3;
/** How many past years say when it usually happens. */
export const PAST_YEARS = 5;

/** The day a value is first looked for: a falling one from July 1, so a cold spring is not autumn. */
export function searchStart(direction: Watch['direction'], year: number): PlainDate {
	return monthDayInYear(direction === 'rises' ? '01-01' : '07-01', year);
}

/**
 * The first day of the year that begins three days running at or past the value, or null.
 * It is looked for from `searchStart`.
 */
export function crossing(
	days: DayValue[],
	watch: Pick<Watch, 'direction' | 'value'>,
	year: number
): PlainDate | null {
	const from = searchStart(watch.direction, year);
	const to = monthDayInYear('12-31', year);
	// A date given twice keeps its later value.
	const values = new Map(days.map((day) => [day.date, day.value]));
	const passes = (date: PlainDate) => {
		const value = values.get(date);
		if (value === undefined || date > to) return false;
		return watch.direction === 'rises' ? value >= watch.value : value <= watch.value;
	};

	const first = [...values.keys()]
		.sort()
		.find(
			(date) =>
				date >= from &&
				Array.from({ length: DAYS_RUNNING }, (_, i) => addDays(date, i)).every(passes)
		);
	return first ?? null;
}

/** The middle of the days it happened in the past years, as 'MM-DD'. The earlier one of two. */
function usualMonthDay(history: DayValue[], watch: Watch, year: number): string | null {
	const monthDays = Array.from({ length: PAST_YEARS }, (_, i) =>
		crossing(history, watch, year - PAST_YEARS + i)
	)
		.filter((date) => date !== null)
		.map((date) => date.slice(5))
		.sort();
	return monthDays[Math.floor((monthDays.length - 1) / 2)] ?? null;
}

/** The day a milestone is expected in the year, and what says so. Null when nothing does. */
export function expectedOn(a: {
	watch: Watch;
	year: number;
	today: PlainDate;
	readings: DayValue[];
	forecast: DayValue[];
	history: DayValue[];
	fallback?: string;
}): { on: PlainDate; by: 'forecast' | 'history' | 'fallback' } | null {
	// Readings come last: what was measured beats what was forecast for the same day.
	const seen = crossing([...a.forecast, ...a.readings], a.watch, a.year);
	if (seen) return { on: seen, by: 'forecast' };

	const usual = usualMonthDay(a.history, a.watch, a.year);
	const monthDay = usual ?? a.fallback;
	if (!monthDay) return null;

	// No crossing shows in the year's readings or forecast, so no day they cover can be expected.
	const lastKnown = [...a.readings, ...a.forecast]
		.map((day) => day.date)
		.filter((date) => date.startsWith(`${a.year}-`))
		.sort()
		.at(-1);
	let on = monthDayInYear(monthDay, a.year);
	if (lastKnown && on <= lastKnown) on = addDays(lastKnown, 1);
	// There is one a year, so the day never leaves it.
	const yearEnd = monthDayInYear('12-31', a.year);
	if (on > yearEnd) on = yearEnd;
	return { on, by: usual ? 'history' : 'fallback' };
}

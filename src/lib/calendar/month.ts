import { addDays, diffDays, type PlainDate } from '../dates';
import { plainDate } from '../schemas/dates';

/** The weeks, from Sunday to Saturday, that hold a month (1 to 12). */
export function monthMatrix(year: number, month: number): PlainDate[][] {
	const first = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
	const daysBefore = new Date(first).getUTCDay();
	const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
	return Array.from({ length: Math.ceil((daysBefore + daysInMonth) / 7) }, (_, week) =>
		Array.from({ length: 7 }, (_, day) => addDays(first, week * 7 + day - daysBefore))
	);
}

/** The same, for a month written 'YYYY-MM'. */
export function weeksOf(month: string): PlainDate[][] {
	const [year, number] = month.split('-').map(Number);
	return monthMatrix(year, number);
}

/** A month as an address gives it, 'YYYY-MM', if it is one whose weeks hold only dates we keep. */
export function readMonth(value: string | null): string | undefined {
	if (!value || !plainDate.safeParse(`${value}-01`).success) return undefined;
	const weeks = weeksOf(value);
	const ends = [weeks[0][0], weeks.at(-1)![6]];
	return ends.every((day) => plainDate.safeParse(day).success) ? value : undefined;
}

/** The month a number of months away. */
export function shiftMonth(month: string, by: number): string {
	const [year, number] = month.split('-').map(Number);
	return new Date(Date.UTC(year, number - 1 + by)).toISOString().slice(0, 7);
}

/** The month to show something in: the one that is shown already, if its weeks hold any of it. */
export function monthShowing(shown: string | undefined, start: PlainDate, end: PlainDate): string {
	if (shown) {
		const days = weeksOf(shown).flat();
		if (start <= days.at(-1)! && end >= days[0]) return shown;
	}
	return start.slice(0, 7);
}

/** The piece of a span that falls in one week. */
export type SpanSegment = {
	id: string;
	row: number;
	startCol: number;
	endCol: number;
	/** Pieces that share a day are in different lanes, counted from the top. */
	lane: number;
	continuesBefore: boolean;
	continuesAfter: boolean;
};

/** Splits spans by week, and puts each piece in the first lane that is free on all of its days. */
export function layoutSpans(
	items: Array<{ id: string; start: PlainDate; end: PlainDate }>,
	matrix: PlainDate[][]
): SpanSegment[] {
	// Of two that start together the longer goes first, so it is on top.
	const spans = items.toSorted((a, b) => diffDays(b.start, a.start) || diffDays(a.end, b.end));
	return matrix.flatMap((week, row) => {
		const [sunday, saturday] = [week[0], week[6]];
		/** The last column taken in each lane. */
		const lanes: number[] = [];
		return spans
			.filter(({ start, end }) => start <= saturday && end >= sunday)
			.map(({ id, start, end }) => {
				const continuesBefore = start < sunday;
				const continuesAfter = end > saturday;
				const startCol = continuesBefore ? 0 : diffDays(sunday, start);
				const endCol = continuesAfter ? 6 : diffDays(sunday, end);
				const free = lanes.findIndex((taken) => taken < startCol);
				const lane = free === -1 ? lanes.length : free;
				lanes[lane] = endCol;
				return { id, row, startCol, endCol, lane, continuesBefore, continuesAfter };
			});
	});
}

/**
 * Shares out the places in one day's box, counted from the top: which of them its chips get, and how
 * many items have to be left out. The last place is where that number goes, so a bar, which has the
 * same place on all of its days, is never in it.
 */
export function fillDay(
	barLanes: number[],
	chipCount: number,
	places: number
): { chips: number[]; hidden: number } {
	const last = places - 1;
	const free = Array.from({ length: places }, (_, place) => place).filter(
		(place) => place === last || !barLanes.includes(place)
	);
	const hiddenBars = barLanes.filter((lane) => lane >= last).length;
	if (!hiddenBars && chipCount <= free.length) {
		return { chips: free.slice(0, chipCount), hidden: 0 };
	}
	const chips = free.slice(0, -1).slice(0, chipCount);
	return { chips, hidden: hiddenBars + chipCount - chips.length };
}

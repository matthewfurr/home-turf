/** Lays a program's steps out into dated occurrences, from what has happened so far. */
import { addDays, diffDays, monthDayInYear, type PlainDate } from '../dates';
import { runChecks } from './checks';
import { seriesFor } from './triggers';
import type {
	Basis,
	ItemFacts,
	LayoutInput,
	LayoutResult,
	LineIn,
	LineOut,
	OccurrenceIn,
	OccurrenceOut,
	StepIn,
	Trigger
} from './types';

type Whenever = Extract<Trigger, { kind: 'whenever' }>;
type After = Extract<Trigger, { kind: 'after' }>;
type Plan = {
	expectedOn: PlainDate;
	dueStart: PlainDate;
	dueEnd: PlainDate;
	from?: Basis['from'];
};
type Undated = { reason: LayoutResult['undated'][number]['reason'] };
/** A step that has been given its days, for later steps to count from. */
type Placed = { step: StepIn; out: OccurrenceOut; stored?: OccurrenceIn };
/** A line that counts toward the rules. A done one may carry its item's facts as they were. */
type Standing = { line: LineOut; state: 'todo' | 'done'; ownFacts?: ItemFacts };

export function layOut(input: LayoutInput): LayoutResult {
	const occurrences: OccurrenceOut[] = [];
	const undated: LayoutResult['undated'] = [];
	const placed = new Map<string, Placed>();

	for (const step of input.steps) {
		const { trigger } = step;
		const stored = input.occurrences.filter((o) => o.stepId === step.id);
		let outs: OccurrenceOut[];
		if (trigger.kind === 'whenever') {
			outs = layOutWhenever(step, trigger, stored, input);
		} else {
			const before = stored.find((o) => o.number === 1);
			const result = layOutOnce(step, trigger, before, input, placed);
			if ('reason' in result) undated.push({ stepId: step.id, reason: result.reason });
			outs = 'reason' in result ? [] : [result];
		}
		occurrences.push(...outs);

		// One that is about to be taken away is nothing to count from.
		const latest = outs.filter((o) => !o.remove).at(-1);
		if (latest) {
			const before = stored.find((o) => o.number === latest.number);
			placed.set(step.id, { step, out: latest, stored: before });
		}
	}
	return { ...checkLines(occurrences, input), undated };
}

/** The occurrences with each line checked against the rules, and what each limit has come to. */
function checkLines(
	occurrences: OccurrenceOut[],
	input: LayoutInput
): Pick<LayoutResult, 'occurrences' | 'totals'> {
	const { steps, entries, rules, choices, moduleFindings, season } = input;
	const itemFacts = new Map(steps.flatMap((s) => s.items).map((i) => [i.id, i.facts]));
	const placed = occurrences.flatMap((out) => {
		const stored = input.occurrences.find(
			(o) => o.stepId === out.stepId && o.number === out.number
		);
		const mayStillGoDown = !out.remove && (!stored || stored.state === 'open');
		return out.lines.flatMap((line): Standing[] => {
			const before = stored?.lines.find((l) => l.state === 'done' && isSameLine(l, line));
			if (before) return [{ line, state: 'done', ownFacts: before.facts }];
			// Any other was left behind when its step closed, so it counts for nothing.
			return mayStillGoDown ? [{ line, state: 'todo' }] : [];
		});
	});
	const all = [...placed, ...doneButNotLaidOut(occurrences, input)];
	const known = all.flatMap(({ line, state, ownFacts }, order) => {
		// What a done line added was settled on its day, whatever its item says now.
		const facts = ownFacts ?? itemFacts.get(line.itemId);
		return facts ? [{ line, state, facts, order }] : [];
	});
	const result = runChecks({
		lines: known.map(({ line, ...rest }) => ({ ...line, ...rest })),
		entries,
		rules,
		choices,
		// Two items are only ever done together when they belong to one step.
		pairs: input.pairs.filter((pair) =>
			steps.some((s) => pair.every((id) => s.items.some((i) => i.id === id)))
		),
		moduleFindings,
		season
	});
	const checked = new Map(known.map(({ line }, i) => [line, result.lines[i]]));
	return {
		occurrences: occurrences.map((o) => ({
			...o,
			lines: o.lines.map((l) => checked.get(l) ?? l)
		})),
		totals: result.totals
	};
}

/**
 * Done lines the layout has no place for: their step is gone or has lost its day, or their item is
 * gone or no longer goes on that subject. They went down all the same, so they still count.
 */
function doneButNotLaidOut(occurrences: OccurrenceOut[], input: LayoutInput): Standing[] {
	return input.occurrences.flatMap((stored) => {
		const out = occurrences.find((o) => o.stepId === stored.stepId && o.number === stored.number);
		return stored.lines
			.filter((l) => l.state === 'done' && !out?.lines.some((placed) => isSameLine(l, placed)))
			.map((l) => ({
				line: lineOut(l.itemId, l.subject, l.doneOn ?? stored.expectedOn),
				state: 'done',
				ownFacts: l.facts
			}));
	});
}

/** A step that comes round once a season, or why it cannot be given a day. */
function layOutOnce(
	step: StepIn,
	trigger: Exclude<Trigger, Whenever>,
	stored: OccurrenceIn | undefined,
	input: LayoutInput,
	placed: Map<string, Placed>
): OccurrenceOut | Undated {
	if (stored && stored.state !== 'open') return asStored(step, stored);
	const plan = planFor(trigger, input, placed);
	if (stored?.pinned) {
		// A day given by hand stands, even when what the step counts from has no day.
		const from = 'reason' in plan ? undefined : plan.from;
		return openOccurrence(step, 1, { ...storedPlan(stored), from }, stored, input.today);
	}
	return 'reason' in plan ? plan : openOccurrence(step, 1, plan, stored, input.today);
}

/** Each time a condition has set the step off, oldest first, and a new one when it is time. */
function layOutWhenever(
	step: StepIn,
	trigger: Whenever,
	stored: OccurrenceIn[],
	{ conditions, today }: LayoutInput
): OccurrenceOut[] {
	const condition = conditions[step.id] ?? 'does_not_hold';
	const outs = [...stored]
		.sort((a, b) => a.number - b.number)
		.map((o) => {
			if (o.state !== 'open') return asStored(step, o);
			const started = o.lines.some((l) => l.state === 'done');
			const out = openOccurrence(step, o.number, storedPlan(o), o, today);
			// While it is not known, what is open stays: a late reading says nothing either way.
			return { ...out, remove: condition === 'does_not_hold' && !started };
		});

	const isOpen = stored.some((o) => o.state === 'open');
	const lastClosed = latestOf(stored.map((o) => o.closedOn));
	const rested = lastClosed === null || diffDays(lastClosed, today) >= trigger.restDays;
	if (condition === 'holds' && !isOpen && rested) {
		const number = Math.max(0, ...stored.map((o) => o.number)) + 1;
		const plan = planFromDay(today, trigger.windowDays);
		outs.push(openOccurrence(step, number, plan, undefined, today));
	}
	return outs;
}

/** The days a trigger gives its step, and what they were counted from. */
function planFor(
	trigger: Exclude<Trigger, Whenever>,
	input: LayoutInput,
	placed: Map<string, Placed>
): Plan | Undated {
	if (trigger.kind === 'date') {
		return planFromDay(monthDayInYear(trigger.on, input.season), trigger.windowDays);
	}

	if (trigger.kind === 'after') {
		// Only steps already placed are found, so a step that names a later one stays undated.
		const earlier = placed.get(trigger.stepId);
		if (!earlier) return { reason: 'follows_undated' };
		const from = countedFrom(trigger, earlier, input.today);
		const expectedOn = addDays(from.date, trigger.minDays);
		return { expectedOn, dueStart: expectedOn, dueEnd: addDays(from.date, trigger.maxDays), from };
	}

	const series = seriesFor(trigger)!;
	const event = input.events[series];
	if (!event) return { reason: 'no_event' };
	const date = event.actual ?? event.expected;
	const expectedOn = addDays(date, trigger.kind === 'event' ? trigger.offsetDays : 0);
	return {
		expectedOn,
		dueStart: addDays(expectedOn, -trigger.beforeDays),
		dueEnd: addDays(expectedOn, trigger.afterDays),
		from: {
			series,
			date,
			happened: event.actual !== null,
			...(event.actual === null && event.expectedBy !== null && { expectedBy: event.expectedBy })
		}
	};
}

/** The day of an earlier step that a later one counts from. */
function countedFrom(
	{ stepId, itemId }: After,
	{ step, out, stored }: Placed,
	today: PlainDate
): NonNullable<Basis['from']> {
	const itemDone = itemId === undefined ? null : itemDoneOn(itemId, step, stored);
	if (itemDone !== null) return { stepId, itemId, date: itemDone, happened: true };
	if (stored?.state === 'done' && stored.closedOn !== null) {
		return { stepId, date: stored.closedOn, happened: true };
	}
	// A step that was skipped should not move the rest, so it counts as if it had gone to plan.
	const isOpen = !stored || stored.state === 'open';
	return { stepId, date: isOpen ? later(out.expectedOn, today) : out.expectedOn, happened: false };
}

/** The last day an item was done, once none of its lines is left to do. */
function itemDoneOn(itemId: string, step: StepIn, stored?: OccurrenceIn): PlainDate | null {
	if (!stored) return null;
	let lines = stored.lines.filter((l) => l.itemId === itemId);
	if (stored.state === 'open') {
		// While the step is open the item goes where it says now, which may not be stored yet.
		const subjects = step.items.find((i) => i.id === itemId)?.facts.subjects ?? [];
		if (!subjects.every((s) => lines.some((l) => l.subject === s))) return null;
		lines = lines.filter((l) => subjects.includes(l.subject));
		if (lines.some((l) => l.state === 'todo')) return null;
	}
	// A closed step has nothing left to do, even where a line was left out and never done.
	return latestOf(lines.filter((l) => l.state === 'done').map((l) => l.doneOn));
}

/** A done or skipped occurrence. Nothing that happens later changes it. */
function asStored(step: StepIn, o: OccurrenceIn): OccurrenceOut {
	return {
		stepId: step.id,
		number: o.number,
		expectedOn: o.expectedOn,
		dueStart: o.dueStart,
		dueEnd: o.dueEnd,
		basis: {
			trigger: step.trigger.kind,
			byHand: false,
			overdue: false,
			movedDays: diffDays(o.baselineExpectedOn, o.expectedOn)
		},
		remove: false,
		lines: o.lines
			.filter((l) => l.state !== 'skipped')
			.map((l) => lineOut(l.itemId, l.subject, l.doneOn ?? o.expectedOn))
	};
}

function openOccurrence(
	step: StepIn,
	number: number,
	{ expectedOn, dueStart, dueEnd, from }: Plan,
	stored: OccurrenceIn | undefined,
	today: PlainDate
): OccurrenceOut {
	// A line still to do is checked as going down today once its day has passed.
	const on = later(expectedOn, today);
	const lines = step.items.flatMap(({ id, facts }) =>
		facts.subjects.flatMap((subject) => {
			const line = stored?.lines.find((l) => l.itemId === id && l.subject === subject);
			if (line?.state === 'skipped') return [];
			return [lineOut(id, subject, line?.state === 'done' ? (line.doneOn ?? on) : on)];
		})
	);
	return {
		stepId: step.id,
		number,
		expectedOn,
		dueStart,
		dueEnd,
		basis: {
			trigger: step.trigger.kind,
			byHand: stored?.pinned ?? false,
			overdue: expectedOn < today,
			movedDays: stored ? diffDays(stored.baselineExpectedOn, expectedOn) : 0,
			...(from && { from })
		},
		remove: false,
		lines
	};
}

function isSameLine(a: LineIn, b: LineOut): boolean {
	return a.itemId === b.itemId && a.subject === b.subject;
}

function lineOut(itemId: string, subject: string, on: PlainDate): LineOut {
	return { itemId, subject, on, leftOut: false, findings: [] };
}

/** The days an open occurrence already has. Moved by hand, it is expected as its window opens. */
function storedPlan({ pinned, expectedOn, dueStart, dueEnd }: OccurrenceIn): Plan {
	return { expectedOn: pinned ? dueStart : expectedOn, dueStart, dueEnd };
}

/** Expected on a day, and due from it for so many days, that day included. */
function planFromDay(day: PlainDate, windowDays: number): Plan {
	return { expectedOn: day, dueStart: day, dueEnd: addDays(day, windowDays - 1) };
}

function later(a: PlainDate, b: PlainDate): PlainDate {
	return a > b ? a : b;
}

function latestOf(days: (PlainDate | null)[]): PlainDate | null {
	return days.reduce((a, b) => (a && b ? later(a, b) : (a ?? b)), null);
}

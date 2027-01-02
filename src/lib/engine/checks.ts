/** Checks what goes down on each subject against the rules, taking what is still to do in date order. */
import { addDays, monthDayInYear, type PlainDate } from '../dates';
import type { Choice, Entry, Finding, ItemFacts, LineOut, Rule, Total } from './types';

type Limit = Extract<Rule, { kind: 'limit' }>;
type Window = Extract<Rule, { kind: 'window' }>;
type Gap = Extract<Rule, { kind: 'gap' }>;
type Together = Extract<Rule, { kind: 'together' }>;
type Figures = Finding['figures'];
type CheckedLine = LineOut & { state: 'todo' | 'done'; facts: ItemFacts; order: number };

// Sums of amounts such as 0.1 come out a hair off, and that must not count as passing a limit.
const TOLERANCE = 1e-9;

/**
 * Gives each line its findings, and says what each limit has come to in the season.
 * The lines come back in the order they were given. Each of `pairs` is two items of one occurrence.
 */
export function runChecks({
	lines,
	entries,
	rules,
	choices,
	pairs,
	moduleFindings,
	season
}: {
	lines: CheckedLine[];
	entries: Entry[];
	rules: Rule[];
	choices: Choice[];
	pairs: [string, string][];
	moduleFindings: Finding[];
	season: number;
}): { lines: LineOut[]; totals: Total[] } {
	const todo = lines
		.filter((l) => l.state === 'todo')
		.sort((a, b) => a.on.localeCompare(b.on) || a.order - b.order);
	const pairFindings = distinctPairs(pairs).flatMap((p) => togetherFindings(p, todo, rules));
	const withChoice = (f: Finding): Finding => ({ ...f, kept: f.kept || isKept(f, choices) });

	const done = lines.filter((l) => l.state === 'done').map(asEntry);
	const applied = [...entries.filter((e) => !e.planned), ...done];
	// What counts so far. A line to do joins it only if it is not left out.
	const counted = [...entries, ...done];
	const checked = new Map<CheckedLine, Pick<LineOut, 'findings' | 'leftOut'>>();
	for (const line of todo) {
		const isOnLine = (f: Finding) => f.itemId === line.itemId && f.subject === line.subject;
		const entry = asEntry(line);
		const findings = [
			...entryFindings(entry, counted, rules).map((f) => ({ ...f, itemId: line.itemId })),
			...moduleFindings.filter(isOnLine),
			...pairFindings.filter(isOnLine)
		].map(withChoice);
		const leftOut = findings.some((f) => f.effect === 'left_out' && !f.kept);
		if (!leftOut) counted.push(entry);
		checked.set(line, { findings, leftOut });
	}

	return {
		lines: lines.map((line) => ({
			itemId: line.itemId,
			subject: line.subject,
			on: line.on,
			...(checked.get(line) ?? { leftOut: false, findings: [] })
		})),
		totals: rules
			.filter((r) => r.kind === 'limit')
			.map((limit) => ({
				ruleKey: limit.key,
				subject: limit.subject,
				applied: rounded(amountInYear(applied, limit, String(season))),
				planned: rounded(amountInYear(counted, limit, String(season))),
				max: rounded(limit.max),
				...(limit.min !== undefined && { min: rounded(limit.min) })
			}))
	};
}

/** What one more entry would meet, if it went down after the others on its day. */
export function checkEntry({
	entry,
	entries,
	rules
}: {
	entry: Entry;
	entries: Entry[];
	rules: Rule[];
}): Finding[] {
	return entryFindings(entry, entries, rules);
}

/** The limits, windows and gaps an entry breaks, given everything else that counts. */
function entryFindings(entry: Entry, others: Entry[], rules: Rule[]): Finding[] {
	return rules.flatMap((rule) => {
		if (rule.kind === 'together' || rule.subject !== entry.subject) return [];
		const figures = brokenBy(entry, others, rule);
		if (!figures) return [];
		return [
			{
				ruleKey: rule.key,
				kind: rule.kind,
				effect: 'left_out' as const,
				itemId: '',
				subject: entry.subject,
				reason: rule.reason,
				sourceUrl: rule.sourceUrl,
				figures,
				kept: false
			}
		];
	});
}

/** The figures that show an entry breaking a rule, or null when it does not. */
function brokenBy(entry: Entry, others: Entry[], rule: Limit | Window | Gap): Figures | null {
	switch (rule.kind) {
		case 'limit':
			return pastLimit(entry, others, rule);
		case 'window':
			return outsideWindow(entry, rule);
		case 'gap':
			return tooSoon(entry, others, rule);
	}
}

/** Everything else in the year has first call on a limit, even what is dated later. */
function pastLimit(entry: Entry, others: Entry[], limit: Limit): Figures | null {
	const year = yearOf(entry.on);
	// Something that adds nothing is no part of the trouble, even when the limit is already passed.
	if (amountInYear([entry], limit, year) <= 0) return null;
	const wouldReach = amountInYear([...others, entry], limit, year);
	if (wouldReach <= limit.max + TOLERANCE) return null;
	return { wouldReach: rounded(wouldReach), max: rounded(limit.max) };
}

function outsideWindow({ on, tags }: Entry, window: Window): Figures | null {
	if (!tags.includes(window.tag)) return null;
	const year = Number(yearOf(on));
	const from = monthDayInYear(window.from, year);
	const to = monthDayInYear(window.to, year);
	if (window.from <= window.to) return on < from || on > to ? { on, from, to } : null;
	// It wraps the year's end, so a day that misses it is waiting for it to open again.
	return on > to && on < from ? { on, from, to: monthDayInYear(window.to, year + 1) } : null;
}

function tooSoon({ on, subject, tags }: Entry, others: Entry[], gap: Gap): Figures | null {
	if (!tags.includes(gap.tag)) return null;
	// The same thing twice on one day goes down together, so neither is too soon after the other.
	const sameDayCounts = gap.tag !== gap.afterTag;
	const lastOn = others
		.filter((e) => e.on < on || (sameDayCounts && e.on === on))
		.filter((e) => e.subject === subject && e.tags.includes(gap.afterTag))
		.reduce<PlainDate | null>((last, e) => (last === null || e.on > last ? e.on : last), null);
	if (lastOn === null) return null;
	const allowedFrom = addDays(lastOn, gap.minDays);
	return on < allowedFrom ? { lastOn, allowedFrom } : null;
}

/** Each pair once, whichever way round it was given. */
function distinctPairs(pairs: [string, string][]): [string, string][] {
	return pairs.filter(
		([a, b], i) => pairs.findIndex(([c, d]) => (a === c && b === d) || (a === d && b === c)) === i
	);
}

/** Whether two items can share a day and a mix, on each subject both are still to go on. */
function togetherFindings(pair: [string, string], todo: CheckedLine[], rules: Rule[]): Finding[] {
	const [first, second] = pair.map((id) => todo.filter((l) => l.itemId === id));
	return first.flatMap((a) => {
		const b = second.find((l) => l.subject === a.subject);
		if (!b) return [];
		const [earlier, later] = a.order < b.order ? [a, b] : [b, a];
		return [
			{
				...togetherAnswer(earlier.facts.tags, later.facts.tags, rules),
				kind: 'together' as const,
				itemId: later.itemId,
				subject: later.subject,
				otherItemId: earlier.itemId,
				kept: false
			}
		];
	});
}

function togetherAnswer(
	tags: string[],
	otherTags: string[],
	rules: Rule[]
): Pick<Finding, 'ruleKey' | 'effect' | 'reason' | 'sourceUrl' | 'note' | 'figures'> {
	const matching = rules.filter(
		(r): r is Together =>
			r.kind === 'together' &&
			((tags.includes(r.tagA) && otherTags.includes(r.tagB)) ||
				(tags.includes(r.tagB) && otherTags.includes(r.tagA)))
	);
	const day = matching.find((r) => r.sameDay !== undefined);
	const mix = matching.find((r) => r.sameMix !== undefined);
	const against = day?.sameDay === 'no' ? day : mix?.sameMix === 'no' ? mix : undefined;
	// Two rules may each give one answer. The finding names the one that says no, if either does.
	const named = against ?? day ?? mix ?? matching.at(0);
	// One rule may decide both answers, and its note is then given once.
	const note = [...new Set([day, mix])].flatMap((r) => r?.note || []).join(' ');
	return {
		ruleKey: named?.key ?? 'together:unknown',
		effect: against ? 'warning' : 'note',
		reason: named?.reason ?? '',
		sourceUrl: named?.sourceUrl ?? '',
		...(note && { note }),
		figures: { sameDay: day?.sameDay ?? 'unknown', sameMix: mix?.sameMix ?? 'unknown' }
	};
}

function isKept({ itemId, ruleKey, subject }: Finding, choices: Choice[]): boolean {
	return choices.some((c) => c.itemId === itemId && c.ruleKey === ruleKey && c.subject === subject);
}

/** A line as it counts toward the rules: only what its item adds to the line's own subject. */
function asEntry({ on, subject, facts }: CheckedLine): Entry {
	const contributions = facts.contributions.filter((c) => c.subject === subject);
	return { on, subject, tags: facts.tags, contributions };
}

/** How much of what a limit measures goes on its subject in a calendar year. */
function amountInYear(entries: Entry[], { measure, subject }: Limit, year: string): number {
	return entries
		.filter((e) => e.subject === subject && yearOf(e.on) === year)
		.flatMap((e) => e.contributions)
		.reduce((sum, c) => (c.measure === measure ? sum + c.amount : sum), 0);
}

/** Drops what adding decimals leaves behind, as in 0.30000000000000004. */
function rounded(amount: number): number {
	return Math.round(amount * 1e6) / 1e6;
}

function yearOf(day: PlainDate): string {
	return day.slice(0, 4);
}

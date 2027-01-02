import { describe, expect, it } from 'vitest';
import { checkEntry, runChecks } from './checks';
import type { Choice, Entry, Finding, ItemFacts, Rule } from './types';

type Checked = Parameters<typeof runChecks>[0];
type Line = Checked['lines'][number];
/** An item on the back, its day, how much 'n' it adds and its tags. */
type Row = [itemId: string, on: string, amount: number, tags?: string[]];

const why = { reason: 'r', sourceUrl: 'https://example.com' };
const limit = {
	kind: 'limit',
	key: 'n:back',
	measure: 'n',
	subject: 'back',
	max: 4,
	min: 2,
	...why
} as const;
const gap = {
	kind: 'gap',
	key: 'gap:back',
	tag: 'p:x',
	afterTag: 'p:x',
	subject: 'back',
	minDays: 28,
	...why
} as const;
const nitrogen = { kind: 'window', key: 'feed:back', tag: 'nitrogen', subject: 'back', ...why };
const summer = { ...nitrogen, kind: 'window', from: '05-01', to: '08-15' } as const;
const winter = { ...nitrogen, kind: 'window', from: '11-01', to: '02-15' } as const;

function facts(subjects: string[], amount: number, tags: string[] = []): ItemFacts {
	return {
		label: '',
		subjects,
		tags,
		contributions: subjects.map((subject) => ({ measure: 'n', subject, amount }))
	};
}

/** Everything `runChecks` takes, with a line still to do for each row. */
function lines(rows: Row[], rules: Rule[], more: Partial<Checked> = {}): Checked {
	return {
		lines: rows.map(([itemId, on, amount, tags], order) => ({
			itemId,
			subject: 'back',
			on,
			leftOut: false,
			findings: [],
			state: 'todo',
			facts: facts(['back'], amount, tags),
			order
		})),
		rules,
		entries: [],
		choices: [],
		pairs: [],
		moduleFindings: [],
		season: 2027,
		...more
	};
}

/** The same lines, with some of them already done. */
function withDone(a: Checked, ...itemIds: string[]): Checked {
	const done = (l: Line): Line => (itemIds.includes(l.itemId) ? { ...l, state: 'done' } : l);
	return { ...a, lines: a.lines.map(done) };
}

function entry(on: string, amount: number, tags: string[] = [], subject = 'back'): Entry {
	return { on, subject, tags, contributions: [{ measure: 'n', amount }] };
}

function keep(itemId: string, ruleKey: string): Choice {
	return { itemId, ruleKey, subject: 'back' };
}

function leftOut(r: ReturnType<typeof runChecks>) {
	return r.lines.map((l) => l.leftOut);
}

describe('a limit', () => {
	const season: Row[] = [
		['a', '2027-05-01', 1.5],
		['b', '2027-06-01', 1.5],
		['c', '2027-07-01', 1.5],
		['d', '2027-08-01', 1.0]
	];

	it('leaves out the line that would pass a limit, and lets a smaller later one in', () => {
		const r = runChecks(lines(season, [limit]));
		expect(leftOut(r)).toEqual([false, false, true, false]);
		expect(r.lines[2].findings[0]).toMatchObject({
			ruleKey: 'n:back',
			effect: 'left_out',
			figures: { wouldReach: 4.5, max: 4 },
			kept: false
		});
		expect(r.totals).toEqual([
			{ ruleKey: 'n:back', subject: 'back', applied: 0, planned: 4, max: 4, min: 2 }
		]);
	});

	it('gives back only what a line is, in the order the lines came', () => {
		const given = lines(season.toReversed(), [limit]);
		const r = runChecks({
			...given,
			lines: given.lines.map((l, i) => ({ ...l, order: 3 - i }))
		});
		expect(r.lines.map((l) => l.itemId)).toEqual(['d', 'c', 'b', 'a']);
		expect(leftOut(r)).toEqual([false, true, false, false]);
		expect(r.lines[0]).toEqual({
			itemId: 'd',
			subject: 'back',
			on: '2027-08-01',
			leftOut: false,
			findings: []
		});
	});

	it('keeps a line the household chose to keep', () => {
		const r = runChecks(lines(season, [limit], { choices: [keep('c', 'n:back')] }));
		expect(leftOut(r)).toEqual([false, false, false, true]);
		expect(r.lines[2].findings).toMatchObject([
			{ figures: { wouldReach: 4.5, max: 4 }, kept: true }
		]);
		expect(r.lines[3].findings).toMatchObject([
			{ figures: { wouldReach: 5.5, max: 4 }, kept: false }
		]);
		expect(r.totals[0]).toMatchObject({ applied: 0, planned: 4.5 });
	});

	it('takes a choice for its own item, rule and subject only', () => {
		const choices = [
			keep('b', 'n:back'),
			keep('c', 'other'),
			{ ...keep('c', 'n:back'), subject: 'front' }
		];
		expect(leftOut(runChecks(lines(season, [limit], { choices })))[2]).toBe(true);
	});

	it('counts a done line and never leaves it out', () => {
		const rows: Row[] = [
			['a', '2027-05-01', 3.0],
			['b', '2027-06-01', 1.5],
			['c', '2027-06-01', 0.5]
		];
		const r = runChecks(withDone(lines(rows, [limit]), 'a', 'b'));
		expect(leftOut(r)).toEqual([false, false, true]);
		expect(r.lines[1].findings).toEqual([]);
		expect(r.lines[2].findings[0].figures).toEqual({ wouldReach: 5, max: 4 });
		expect(r.totals[0]).toMatchObject({ applied: 4.5, planned: 4.5 });
	});

	it('takes entries and done lines before lines to do on one day', () => {
		const rows: Row[] = [
			['todo', '2027-05-01', 1.5],
			['done', '2027-05-01', 1.5]
		];
		const given = lines(rows, [limit], { entries: [entry('2027-05-01', 1.5)] });
		const r = runChecks(withDone(given, 'done'));
		expect(r.lines[0].findings[0].figures).toEqual({ wouldReach: 4.5, max: 4 });
	});

	it('counts an entry from outside the program', () => {
		const rows: Row[] = [
			['a', '2027-05-01', 1.0],
			['b', '2027-06-01', 1.5]
		];
		const entries = [entry('2027-04-01', 3.0), entry('2027-04-01', 9, [], 'front')];
		const r = runChecks(lines(rows, [limit], { entries }));
		expect(leftOut(r)).toEqual([false, true]);
		expect(r.totals[0]).toMatchObject({ applied: 3, planned: 4 });
	});

	it('counts every entry of the year first, even one dated after the line', () => {
		const entries = [entry('2027-08-01', 3.0), entry('2028-01-01', 9)];
		const r = runChecks(lines([['a', '2027-06-01', 1.5]], [limit], { entries }));
		expect(leftOut(r)).toEqual([true]);
		expect(r.lines[0].findings[0].figures).toEqual({ wouldReach: 4.5, max: 4 });
	});

	it('counts a planned entry as planned and not as applied', () => {
		const entries = [entry('2027-04-01', 1), { ...entry('2027-08-01', 2), planned: true }];
		const rows: Row[] = [
			['a', '2027-05-01', 1.5],
			['b', '2027-06-01', 1]
		];
		const r = runChecks(lines(rows, [limit], { entries }));
		expect(leftOut(r)).toEqual([true, false]);
		expect(r.totals[0]).toMatchObject({ applied: 1, planned: 4 });
	});

	it('counts a line that slid into January in the new year', () => {
		const r = runChecks(
			lines(
				[
					['a', '2027-06-01', 3.5],
					['b', '2028-01-05', 1.0]
				],
				[limit]
			)
		);
		expect(r.lines[1].leftOut).toBe(false);
		expect(r.totals[0].planned).toBe(3.5);
	});

	it('leaves a line out on one area and not the other', () => {
		const given = lines([['a', '2027-05-01', 0]], [{ ...limit, key: 'n:front', subject: 'front' }]);
		const both = facts(['front', 'back'], 5);
		const r = runChecks({
			...given,
			lines: both.subjects.map((subject, order) => ({
				...given.lines[0],
				subject,
				facts: both,
				order
			}))
		});
		expect(leftOut(r)).toEqual([true, false]);
		expect(r.lines[0].findings[0]).toMatchObject({
			subject: 'front',
			figures: { wouldReach: 5, max: 4 }
		});
		expect(r.lines[1].findings).toEqual([]);
	});

	it('lets lines in right up to the maximum, whatever their sum rounds to', () => {
		const tenths = (n: number) =>
			Array.from({ length: n }, (_, i): Row => [`i${i}`, `2027-05-0${i + 1}`, 0.1]);
		const upTo = (max: number, n: number) =>
			leftOut(runChecks(lines(tenths(n), [{ ...limit, max }])));
		expect(upTo(0.4, 4)).toEqual([false, false, false, false]);
		// Three tenths add up to a little more than 0.3.
		expect(upTo(0.3, 4)).toEqual([false, false, false, true]);
	});

	it('rounds away what adding decimals leaves behind', () => {
		const rows: Row[] = [
			['a', '2027-05-01', 0.1],
			['b', '2027-05-02', 0.1],
			['c', '2027-05-03', 0.1]
		];
		expect(runChecks(lines(rows, [limit])).totals[0].planned).toBe(0.3);
		expect(runChecks(withDone(lines(rows, [limit]), 'a', 'b', 'c')).totals[0].applied).toBe(0.3);
		const r = runChecks(lines(rows, [{ ...limit, max: 0.25 }]));
		expect(r.lines[2].findings[0].figures).toEqual({ wouldReach: 0.3, max: 0.25 });
	});

	it('has nothing to say about a line that adds nothing, even past the maximum', () => {
		const entries = [entry('2027-04-01', 5)];
		const r = runChecks(lines([['a', '2027-05-01', 0]], [limit], { entries }));
		expect(r.lines[0].findings).toEqual([]);
	});

	it('gives a total of nothing when nothing counts', () => {
		const noMinimum = { ...limit, min: undefined };
		expect(runChecks(lines([], [noMinimum])).totals).toStrictEqual([
			{ ruleKey: 'n:back', subject: 'back', applied: 0, planned: 0, max: 4 }
		]);
	});
});

describe('a window', () => {
	const on = (day: string, rule: Rule) =>
		runChecks(lines([['a', day, 0, ['nitrogen']]], [rule])).lines[0];

	it('leaves out a tagged line outside its window, with the window’s dates', () => {
		const line = on('2027-08-20', summer);
		expect(line.leftOut).toBe(true);
		expect(line.findings[0].figures).toEqual({
			on: '2027-08-20',
			from: '2027-05-01',
			to: '2027-08-15'
		});
	});

	it('takes in its first and last days', () => {
		const days = ['2027-04-30', '2027-05-01', '2027-08-15', '2027-08-16'];
		expect(days.map((d) => on(d, summer).leftOut)).toEqual([true, false, false, true]);
	});

	it('has nothing to say about a line without its tag, or on another subject', () => {
		const untagged = runChecks(lines([['a', '2027-08-20', 0, ['iron']]], [summer]));
		expect(untagged.lines[0].findings).toEqual([]);
		expect(on('2027-08-20', { ...summer, subject: 'front' }).findings).toEqual([]);
	});

	it('reads a window that wraps the year’s end', () => {
		const days = ['2027-01-10', '2027-02-15', '2027-11-01', '2027-12-31'];
		expect(days.map((d) => on(d, winter).leftOut)).toEqual([false, false, false, false]);
		const missed = on('2027-03-01', winter);
		expect(missed.leftOut).toBe(true);
		expect(missed.findings[0].figures).toEqual({
			on: '2027-03-01',
			from: '2027-11-01',
			to: '2028-02-15'
		});
	});
});

describe('a gap', () => {
	const x = ['p:x'];

	it('leaves out a line too soon after the last, and says when it would be allowed', () => {
		const entries = [entry('2027-05-01', 0, x), entry('2027-06-01', 0, x)];
		const r = runChecks(lines([['a', '2027-06-20', 0, x]], [gap], { entries }));
		expect(r.lines[0].leftOut).toBe(true);
		expect(r.lines[0].findings[0].figures).toEqual({
			lastOn: '2027-06-01',
			allowedFrom: '2027-06-29'
		});
	});

	it('allows a line on the first day the gap is over', () => {
		const entries = [entry('2027-06-01', 0, x)];
		const r = runChecks(lines([['a', '2027-06-29', 0, x]], [gap], { entries }));
		expect(r.lines[0].findings).toEqual([]);
	});

	it('measures from the other tag, on the same subject, across the year’s end', () => {
		const rule = { ...gap, afterTag: 'p:y' };
		const check = (...entries: Entry[]) =>
			runChecks(lines([['a', '2028-01-05', 0, x]], [rule], { entries })).lines[0].leftOut;
		expect(check(entry('2027-12-20', 0, ['p:y']))).toBe(true);
		expect(check(entry('2027-12-20', 0, x), entry('2027-12-20', 0, ['p:y'], 'front'))).toBe(false);
	});

	it('does not measure from a line that was left out', () => {
		const rows: Row[] = [
			['a', '2027-06-01', 0, x],
			['b', '2027-06-20', 0, x],
			['c', '2027-06-30', 0, x]
		];
		expect(leftOut(runChecks(lines(rows, [gap])))).toEqual([false, true, false]);
		const kept = runChecks(lines(rows, [gap], { choices: [keep('b', 'gap:back')] }));
		expect(leftOut(kept)).toEqual([false, false, true]);
		expect(kept.lines[2].findings[0].figures).toMatchObject({ lastOn: '2027-06-20' });
	});

	it('lets two lines go down on one day, and still measures both from the last day', () => {
		const rows: Row[] = [
			['a', '2027-06-20', 0, x],
			['b', '2027-06-20', 0, x]
		];
		expect(leftOut(runChecks(lines(rows, [gap])))).toEqual([false, false]);
		const r = runChecks(
			lines(rows, [gap], {
				entries: [entry('2027-06-01', 0, x)],
				choices: [keep('a', 'gap:back')]
			})
		);
		expect(leftOut(r)).toEqual([false, true]);
		expect(r.lines[1].findings[0].figures).toMatchObject({ lastOn: '2027-06-01' });
	});

	describe('between two different tags on one day', () => {
		const seedAfterPre = { ...gap, key: 'seed', tag: 'seed', afterTag: 'pre', minDays: 60 };
		const day = '2027-03-01';
		const pre: Row = ['pre', day, 0, ['pre']];
		const seed: Row = ['seed', day, 0, ['seed']];
		const figures = { lastOn: day, allowedFrom: '2027-04-30' };

		it('leaves out the later of two lines to do', () => {
			const r = runChecks(lines([pre, seed], [seedAfterPre]));
			expect(leftOut(r)).toEqual([false, true]);
			expect(r.lines[1].findings[0].figures).toEqual(figures);
		});

		it('leaves out a line after an entry, planned or not', () => {
			for (const planned of [false, true]) {
				const entries = [{ ...entry(day, 0, ['pre']), planned }];
				const r = runChecks(lines([seed], [seedAfterPre], { entries }));
				expect(leftOut(r)).toEqual([true]);
				expect(r.lines[0].findings[0].figures).toEqual(figures);
			}
		});

		it('has nothing to say when they go down the other way round', () => {
			const r = runChecks(lines([seed, pre], [seedAfterPre]));
			expect(r.lines.flatMap((l) => l.findings)).toEqual([]);
		});

		it('is met by one more entry', () => {
			const findings = checkEntry({
				entry: entry(day, 0, ['seed']),
				entries: [entry(day, 0, ['pre'])],
				rules: [seedAfterPre]
			});
			expect(findings).toMatchObject([{ ruleKey: 'seed', figures }]);
		});
	});
});

describe('two rules on one line', () => {
	const rows: Row[] = [
		['a', '2027-08-20', 5, ['nitrogen']],
		['b', '2027-08-21', 3]
	];

	it('gives a finding for each, and counts the line for nothing until both are kept', () => {
		const check = (...choices: Choice[]) => runChecks(lines(rows, [limit, summer], { choices }));
		const r = check();
		expect(r.lines[0].findings.map((f) => f.ruleKey)).toEqual(['n:back', 'feed:back']);
		expect(leftOut(r)).toEqual([true, false]);

		const one = check(keep('a', 'n:back'));
		expect(one.lines[0].findings.map((f) => f.kept)).toEqual([true, false]);
		expect(leftOut(one)).toEqual([true, false]);

		const both = check(keep('a', 'n:back'), keep('a', 'feed:back'));
		expect(leftOut(both)).toEqual([false, true]);
	});
});

describe('two items together', () => {
	const rows: Row[] = [
		['a', '2027-05-01', 0, ['p:a', 't:liquid']],
		['b', '2027-05-01', 0, ['p:b', 't:liquid']]
	];
	const pairs: [string, string][] = [['b', 'a']];
	const products: Rule = {
		kind: 'together',
		key: 'products',
		tagA: 'p:a',
		tagB: 'p:b',
		sameDay: 'yes',
		...why
	};
	const liquids: Rule = {
		kind: 'together',
		key: 'liquids',
		tagA: 't:liquid',
		tagB: 't:liquid',
		sameMix: 'no',
		reason: 'They curdle.',
		sourceUrl: 'https://example.com/liquids'
	};
	const check = (rules: Rule[], more: Partial<Checked> = {}) =>
		runChecks(lines(rows, rules, { pairs, ...more }));

	it('answers each of same day and same mix from the first rule that states it', () => {
		const never: Rule = { ...products, key: 'never', sameDay: 'no', sameMix: 'yes' };
		const r = check([products, liquids, never]);
		expect(r.lines[0].findings).toEqual([]);
		expect(r.lines[1].findings).toHaveLength(1);
		const [finding] = r.lines[1].findings;
		expect(finding).toMatchObject({
			kind: 'together',
			effect: 'warning',
			itemId: 'b',
			otherItemId: 'a',
			figures: { sameDay: 'yes', sameMix: 'no' }
		});
		// The rule that gives the warning is the one it names.
		expect(finding).toMatchObject({ ruleKey: 'liquids', reason: 'They curdle.' });
		expect(r.lines[1].leftOut).toBe(false);
	});

	it('reads a rule’s tags either way round', () => {
		const turned: Rule = { ...products, tagA: 'p:b', tagB: 'p:a' };
		expect(check([turned]).lines[1].findings).toMatchObject([
			{ ruleKey: 'products', effect: 'note', figures: { sameDay: 'yes', sameMix: 'unknown' } }
		]);
	});

	it('needs one tag on each item', () => {
		const both: Rule = { ...products, tagA: 'p:a', tagB: 't:liquid' };
		const onlyOne: Rule = { ...products, tagA: 'p:a', tagB: 'p:a' };
		expect(check([both]).lines[1].findings[0].ruleKey).toBe('products');
		expect(check([onlyOne]).lines[1].findings[0].ruleKey).toBe('together:unknown');
	});

	it('says not known when no rule speaks', () => {
		const [finding] = check([]).lines[1].findings;
		expect(finding).toMatchObject({
			effect: 'note',
			figures: { sameDay: 'unknown', sameMix: 'unknown' }
		});
		expect(finding).toMatchObject({ ruleKey: 'together:unknown', reason: '', sourceUrl: '' });
	});

	it('passes on the note of each rule that decided an answer, the same day’s first', () => {
		const day: Rule = { ...products, note: 'Water between them.' };
		const mix: Rule = { ...liquids, note: 'Use two tanks.' };
		const unused: Rule = { ...products, key: 'unused', note: 'Not needed.' };
		const noteOf = (...rules: Rule[]) => check(rules).lines[1].findings[0].note;
		expect(noteOf(mix, day, unused)).toBe('Water between them. Use two tanks.');
		expect(noteOf(products, mix)).toBe('Use two tanks.');
		expect(noteOf({ ...day, sameMix: 'yes' })).toBe('Water between them.');
		expect(check([products, liquids]).lines[1].findings[0]).not.toHaveProperty('note');
	});

	it('gives one finding for a pair given twice, or both ways round', () => {
		const twice: [string, string][] = [
			['a', 'b'],
			['b', 'a'],
			['a', 'b']
		];
		expect(check([liquids], { pairs: twice }).lines[1].findings).toHaveLength(1);
	});

	it('is acknowledged by a choice', () => {
		const r = check([liquids], { choices: [keep('b', 'liquids')] });
		expect(r.lines[1].findings).toMatchObject([{ effect: 'warning', kept: true }]);
	});

	it('has nothing to say once one of them is done, or when the pair is not asked about', () => {
		const given = lines(rows, [liquids], { pairs });
		expect(runChecks(withDone(given, 'a')).lines[1].findings).toEqual([]);
		expect(check([liquids], { pairs: [] }).lines[1].findings).toEqual([]);
	});

	it('gives one finding for each subject the two share', () => {
		const given = lines(rows, [liquids], { pairs });
		const [a, b] = given.lines;
		const all = [a, { ...a, subject: 'front' }, b, { ...b, subject: 'front' }];
		const r = runChecks({
			...given,
			lines: [...all, { ...b, subject: 'side' }].map((l, order) => ({ ...l, order }))
		});
		expect(r.lines.map((l) => l.findings.map((f) => f.subject))).toEqual([
			[],
			[],
			['back'],
			['front'],
			[]
		]);
	});
});

describe('a finding of the module’s own', () => {
	const rows: Row[] = [
		['a', '2027-05-01', 3],
		['b', '2027-06-01', 3]
	];
	const own: Finding = {
		ruleKey: 'label:back',
		kind: 'module',
		effect: 'left_out',
		itemId: 'a',
		subject: 'back',
		figures: {},
		kept: false,
		...why
	};

	it('leaves its line out, which makes room for a later one', () => {
		const r = runChecks(lines(rows, [limit], { moduleFindings: [own] }));
		expect(r.lines[0].findings).toEqual([own]);
		expect(leftOut(r)).toEqual([true, false]);
	});

	it('has no effect once it is kept', () => {
		const choices = [keep('a', 'label:back')];
		const r = runChecks(lines(rows, [limit], { moduleFindings: [own], choices }));
		expect(r.lines[0].findings).toEqual([{ ...own, kept: true }]);
		expect(leftOut(r)).toEqual([false, true]);
	});

	it('leaves the line in when it only warns', () => {
		const warning: Finding = { ...own, effect: 'warning' };
		const r = runChecks(lines(rows, [], { moduleFindings: [warning] }));
		expect(r.lines[0]).toMatchObject({ leftOut: false, findings: [warning] });
	});

	it('goes only on a line that is still to do', () => {
		const moduleFindings = [own, { ...own, itemId: 'gone' }];
		const r = runChecks(withDone(lines(rows, [], { moduleFindings }), 'a'));
		expect(r.lines.flatMap((l) => l.findings)).toEqual([]);
	});
});

describe('one more entry', () => {
	it('tells what one more entry would meet', () => {
		const entries = [entry('2027-04-01', 3)];
		const findings = checkEntry({ entry: entry('2027-05-01', 1.5), entries, rules: [limit] });
		expect(findings[0].figures).toEqual({ wouldReach: 4.5, max: 4 });
		expect(findings).toMatchObject([{ itemId: '', subject: 'back', kept: false }]);
	});

	it('counts what is down for later in the year toward a limit', () => {
		const entries = [entry('2027-08-01', 3)];
		const findings = checkEntry({ entry: entry('2027-06-01', 1.5), entries, rules: [limit] });
		expect(findings).toMatchObject([{ figures: { wouldReach: 4.5, max: 4 } }]);
	});

	it('meets windows and gaps too, and never a rule about two items', () => {
		const tags = ['nitrogen', 'p:x'];
		const together: Rule = {
			kind: 'together',
			key: 't',
			tagA: 'p:x',
			tagB: 'p:x',
			sameDay: 'no',
			...why
		};
		const findings = checkEntry({
			entry: entry('2027-08-20', 0, tags),
			entries: [entry('2027-08-01', 0, tags), entry('2027-08-20', 0, tags)],
			rules: [together, limit, summer, gap]
		});
		expect(findings.map((f) => f.kind)).toEqual(['window', 'gap']);
	});

	it('meets nothing when it breaks nothing', () => {
		expect(checkEntry({ entry: entry('2027-05-01', 4), entries: [], rules: [limit] })).toEqual([]);
	});
});

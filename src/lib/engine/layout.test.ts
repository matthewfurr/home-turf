import { describe, expect, it } from 'vitest';
import { addDays, diffDays, type PlainDate } from '../dates';
import { layOut as layOutRun } from './layout';
import type {
	Finding,
	ItemFacts,
	LayoutInput,
	LayoutResult,
	LineIn,
	OccurrenceIn,
	OccurrenceOut,
	Rule,
	StepIn,
	Trigger
} from './types';

type Change = (o: OccurrenceIn) => OccurrenceIn;
type Overrides = Partial<LayoutInput> & { close?: Record<string, Change> };

/** Items by id, each with the subjects it goes on. */
function step(
	id: string,
	trigger: Trigger,
	items: Record<string, string[]> = { [`${id}-item`]: ['front'] }
): StepIn {
	return {
		id,
		trigger,
		items: Object.entries(items).map(([itemId, subjects]) => ({
			id: itemId,
			facts: { label: itemId, subjects, tags: [], contributions: [] }
		}))
	};
}

function input(overrides: Partial<LayoutInput>): LayoutInput {
	return {
		season: 2027,
		today: '2027-01-10',
		steps: [],
		events: {},
		occurrences: [],
		conditions: {},
		rules: [],
		choices: [],
		entries: [],
		pairs: [],
		moduleFindings: [],
		...overrides
	};
}

// A result does not say what it was worked out from, so `feed` looks it up here.
const inputs = new WeakMap<LayoutResult, LayoutInput>();
function layOut(given: LayoutInput): LayoutResult {
	const result = layOutRun(given);
	inputs.set(result, given);
	return result;
}

/** The next input, with a result written down as the service would and some steps then changed. */
function feed(result: LayoutResult, { close = {}, ...overrides }: Overrides = {}): LayoutInput {
	const given = inputs.get(result)!;
	const occurrences = result.occurrences.map((out): OccurrenceIn => {
		const before = given.occurrences.find(
			(o) => o.stepId === out.stepId && o.number === out.number
		);
		const written: OccurrenceIn = {
			stepId: out.stepId,
			number: out.number,
			state: before?.state ?? 'open',
			closedOn: before?.closedOn ?? null,
			expectedOn: out.expectedOn,
			dueStart: out.dueStart,
			dueEnd: out.dueEnd,
			baselineExpectedOn: before?.baselineExpectedOn ?? out.expectedOn,
			pinned: before?.pinned ?? false,
			lines:
				before?.lines ??
				out.lines.map(({ itemId, subject }) => ({ itemId, subject, state: 'todo', doneOn: null }))
		};
		return close[out.stepId]?.(written) ?? written;
	});
	return { ...given, occurrences, ...overrides };
}

/** The input once it has been laid out and these things have happened to its steps. */
function after(given: LayoutInput, close: Record<string, Change>): LayoutInput {
	return feed(layOut(given), { close });
}

function done(on: PlainDate): Change {
	return (o) => ({
		...o,
		state: 'done',
		closedOn: on,
		lines: o.lines.map((l) => (l.state === 'todo' ? { ...l, state: 'done', doneOn: on } : l))
	});
}

/** Skipped some days after the day it was expected, so the two cannot be mixed up. */
function skipped(expectedOn: PlainDate): Change {
	return (o) => ({
		...o,
		state: 'skipped',
		closedOn: addDays(expectedOn, 10),
		expectedOn,
		dueStart: addDays(expectedOn, diffDays(o.expectedOn, o.dueStart)),
		dueEnd: addDays(expectedOn, diffDays(o.expectedOn, o.dueEnd)),
		lines: o.lines.map((l) => ({ ...l, state: 'skipped' }))
	});
}

function pinned(dueStart: PlainDate, dueEnd: PlainDate): Change {
	return (o) => ({ ...o, pinned: true, dueStart, dueEnd });
}

/** Changes one item's lines, or its line on one subject, and leaves the step as it is. */
function line(itemId: string, change: Partial<LineIn>, subject?: string): Change {
	return (o) => ({
		...o,
		lines: o.lines.map((l) =>
			l.itemId === itemId && (subject === undefined || l.subject === subject)
				? { ...l, ...change }
				: l
		)
	});
}

function dates(r: LayoutResult) {
	return r.occurrences.map((o) => [o.stepId, o.expectedOn, o.dueStart, o.dueEnd]);
}
function of(r: LayoutResult, stepId: string): OccurrenceOut {
	return r.occurrences.find((o) => o.stepId === stepId)!;
}

const soil = 'milestone:soil_temp:rises:12.8';
const chain = [
	step('s1', {
		kind: 'milestone',
		measure: 'soil_temp',
		direction: 'rises',
		value: 12.8,
		beforeDays: 14,
		afterDays: 14
	}),
	step('s2', { kind: 'after', stepId: 's1', minDays: 28, maxDays: 42 }),
	step('s3', { kind: 'after', stepId: 's2', minDays: 28, maxDays: 42 })
];
const base = input({
	season: 2027,
	today: '2027-01-10',
	steps: chain,
	events: { [soil]: { expected: '2027-02-24', actual: null, expectedBy: 'history' } }
});

describe('a chain of steps', () => {
	it('dates a chain from a milestone, and says what the date rests on', () => {
		expect(layOut(base).occurrences[0].basis.from).toEqual({
			series: soil,
			date: '2027-02-24',
			happened: false,
			expectedBy: 'history'
		});
		expect(dates(layOut(base))).toEqual([
			['s1', '2027-02-24', '2027-02-10', '2027-03-10'],
			['s2', '2027-03-24', '2027-03-24', '2027-04-07'],
			['s3', '2027-04-21', '2027-04-21', '2027-05-05']
		]);
	});

	it('moves the later steps when one goes down late, and says by how much', () => {
		const r = layOut(after(base, { s1: done('2027-03-03') }));
		expect(dates(r)[1]).toEqual(['s2', '2027-03-31', '2027-03-31', '2027-04-14']);
		expect(r.occurrences[1].basis).toMatchObject({
			movedDays: 7,
			from: { stepId: 's1', date: '2027-03-03', happened: true }
		});
	});

	it('counts an overdue step from today, so the ones after it slide', () => {
		const r = layOut({ ...after(base, { s1: done('2027-03-03') }), today: '2027-04-10' });
		expect(r.occurrences[1].basis.overdue).toBe(true);
		expect(r.occurrences[1].lines[0].on).toBe('2027-04-10');
		expect(dates(r)[2]).toEqual(['s3', '2027-05-08', '2027-05-08', '2027-05-22']);
		expect(r.occurrences[2].basis.from).toEqual({
			stepId: 's2',
			date: '2027-04-10',
			happened: false
		});
	});

	it('does not call a step overdue on its expected day', () => {
		expect(layOut({ ...base, today: '2027-02-24' }).occurrences[0].basis.overdue).toBe(false);
	});

	it('leaves a step moved by hand where it was put, and counts from there', () => {
		const r = layOut(
			after(base, { s1: done('2027-03-03'), s2: pinned('2027-04-20', '2027-04-25') })
		);
		expect(dates(r)[1]).toEqual(['s2', '2027-04-20', '2027-04-20', '2027-04-25']);
		expect(dates(r)[2][1]).toBe('2027-05-18');
		expect(r.occurrences.map((o) => o.basis.byHand)).toEqual([false, true, false]);
		expect(r.occurrences[1].basis.movedDays).toBe(27);
		expect(r.occurrences[1].basis.from).toEqual({
			stepId: 's1',
			date: '2027-03-03',
			happened: true
		});
	});

	it('does not move the rest when a step is skipped', () => {
		const r = layOut({
			...after(base, { s1: done('2027-03-03'), s2: skipped('2027-03-31') }),
			today: '2027-06-01'
		});
		expect(dates(r)[2][1]).toBe('2027-04-28');
		expect(r.occurrences[2].basis.from).toEqual({
			stepId: 's2',
			date: '2027-03-31',
			happened: false
		});
	});

	it('gives the same answer when fed its own answer', () => {
		expect(layOut(feed(layOut(base)))).toEqual(layOut(base));
	});
});

describe('a step that counts from a named item', () => {
	const named = {
		...base,
		steps: [
			chain[0],
			step(
				's2',
				{ kind: 'after', stepId: 's1', minDays: 28, maxDays: 42 },
				{ fert: ['front', 'back'], lime: ['front'] }
			),
			step('s3', { kind: 'after', stepId: 's2', itemId: 'fert', minDays: 28, maxDays: 42 })
		]
	};

	it('counts from a named item once that item is done, though the step is still open', () => {
		const r = layOut(
			after(named, {
				s2: (o) =>
					line(
						'fert',
						{ doneOn: '2027-04-01' },
						'back'
					)(line('fert', { state: 'done', doneOn: '2027-04-02' })(o))
			})
		);
		expect(of(r, 's3').expectedOn).toBe('2027-04-30');
		expect(of(r, 's3').basis.from).toEqual({
			stepId: 's2',
			itemId: 'fert',
			date: '2027-04-02',
			happened: true
		});
	});

	it('waits for every line of the named item', () => {
		const r = layOut(
			after(named, { s2: line('fert', { state: 'done', doneOn: '2027-04-02' }, 'front') })
		);
		expect(of(r, 's3').expectedOn).toBe('2027-04-21');
	});

	it('waits for a subject the named item has gained since it was stored', () => {
		const given = after(named, { s2: line('fert', { state: 'done', doneOn: '2027-04-02' }) });
		const steps = structuredClone(given.steps);
		steps[1].items[0].facts.subjects.push('side');
		expect(of(layOut({ ...given, steps }), 's3').expectedOn).toBe('2027-04-21');
	});

	const doneOnTheFront = line('fert', { state: 'done', doneOn: '2027-04-02' }, 'front');
	const skippedOnTheBack = line('fert', { state: 'skipped' }, 'back');
	const fromFert = { stepId: 's2', itemId: 'fert', date: '2027-04-02', happened: true };

	it('counts from a named item done on one subject and skipped on the other', () => {
		const r = layOut(after(named, { s2: (o) => skippedOnTheBack(doneOnTheFront(o)) }));
		expect(of(r, 's3').expectedOn).toBe('2027-04-30');
		expect(of(r, 's3').basis.from).toEqual(fromFert);
	});

	it('still counts from that item once another one closes the step later', () => {
		const r = layOut(
			after(named, { s2: (o) => done('2027-04-05')(skippedOnTheBack(doneOnTheFront(o))) })
		);
		expect(of(r, 's3').expectedOn).toBe('2027-04-30');
		expect(of(r, 's3').basis.from).toEqual(fromFert);
	});

	it('counts from the named item in a closed step, though one of its lines was never done', () => {
		const r = layOut(
			after(named, {
				s2: (o) => ({ ...doneOnTheFront(o), state: 'done', closedOn: '2027-04-05' })
			})
		);
		expect(of(r, 's3').expectedOn).toBe('2027-04-30');
		expect(of(r, 's3').basis.from).toEqual(fromFert);
	});

	it('counts from the whole step when the named item is never done', () => {
		const r = layOut(
			after(named, { s2: (o) => done('2027-04-05')(line('fert', { state: 'skipped' })(o)) })
		);
		expect(of(r, 's3').expectedOn).toBe('2027-05-03');
		expect(of(r, 's3').basis.from).toEqual({
			stepId: 's2',
			date: '2027-04-05',
			happened: true
		});
	});
});

describe('a dated step', () => {
	it('puts a dated step on its day, and 29 February on the 28th outside a leap year', () => {
		const r = layOut(input({ steps: [step('d', { kind: 'date', on: '02-29', windowDays: 14 })] }));
		expect(dates(r)[0]).toEqual(['d', '2027-02-28', '2027-02-28', '2027-03-13']);
		expect(r.occurrences[0].basis).toEqual({
			trigger: 'date',
			byHand: false,
			overdue: false,
			movedDays: 0
		});
		expect(r.occurrences[0].basis).not.toHaveProperty('from');
	});
});

describe('a step that follows an event', () => {
	const frost = (offsetDays: number) =>
		input({
			steps: [
				step('e', {
					kind: 'event',
					series: 'frost:last',
					edge: 'start',
					offsetDays,
					beforeDays: 0,
					afterDays: 6
				})
			],
			events: {
				'frost:last': { expected: '2027-03-20', actual: '2027-03-25', expectedBy: 'history' }
			}
		});

	it('follows what happened over what was expected for an event', () => {
		const r = layOut(frost(7));
		expect(dates(r)).toEqual([['e', '2027-04-01', '2027-04-01', '2027-04-07']]);
		expect(r.occurrences[0].basis.from).toEqual({
			series: 'frost:last',
			date: '2027-03-25',
			happened: true
		});
		expect(r.occurrences[0].basis.from).not.toHaveProperty('expectedBy');
	});

	it('comes before the event when the offset is negative', () => {
		expect(dates(layOut(frost(-30)))).toEqual([['e', '2027-02-23', '2027-02-23', '2027-03-01']]);
	});

	it('leaves out how the day was expected when that is not known', () => {
		const events = {
			'frost:last': { expected: '2027-03-20', actual: null, expectedBy: null }
		};
		const from = layOut({ ...frost(7), events }).occurrences[0].basis.from;
		expect(from).toEqual({ series: 'frost:last', date: '2027-03-20', happened: false });
		expect(from).not.toHaveProperty('expectedBy');
	});
});

describe('a whenever step', () => {
	const w = [
		step('w', {
			kind: 'whenever',
			measure: 'rain',
			lookbackDays: 21,
			aggregate: 'sum',
			below: 2.5,
			windowDays: 7,
			restDays: 7
		})
	];
	const raise = () => layOut(input({ today: '2027-06-10', steps: w, conditions: { w: 'holds' } }));

	it('raises a whenever step when its condition holds, takes it away when it stops, and rests', () => {
		const first = raise();
		expect(dates(first)).toEqual([['w', '2027-06-10', '2027-06-10', '2027-06-16']]);
		expect(first.occurrences[0].basis).not.toHaveProperty('from');
		expect(layOut(feed(first, { conditions: { w: 'does_not_hold' } })).occurrences[0].remove).toBe(
			true
		);
		const close = { w: done('2027-06-11') };
		expect(
			layOut(feed(first, { conditions: { w: 'holds' }, close, today: '2027-06-14' })).occurrences
		).toHaveLength(1);
		expect(
			layOut(feed(first, { conditions: { w: 'holds' }, close, today: '2027-06-17' })).occurrences
		).toHaveLength(1);
		const second = layOut(feed(first, { conditions: { w: 'holds' }, close, today: '2027-06-18' }));
		expect(second.occurrences).toHaveLength(2);
		expect(second.occurrences[1]).toMatchObject({ number: 2, expectedOn: '2027-06-18' });
	});

	it('raises nothing when its condition does not hold or is not given', () => {
		expect(layOut(input({ steps: w, conditions: { w: 'does_not_hold' } })).occurrences).toEqual([]);
		expect(layOut(input({ steps: w })).occurrences).toEqual([]);
	});

	it('is left as it is while its condition is not known', () => {
		const first = raise();
		const r = layOut(feed(first, { conditions: { w: 'not_known' } }));
		expect(r.occurrences).toEqual(first.occurrences);
		const dayAfter = layOut(feed(first, { conditions: { w: 'not_known' }, today: '2027-06-11' }));
		expect(dates(dayAfter)).toEqual(dates(first));
		expect(dayAfter.occurrences[0].remove).toBe(false);
	});

	it('is not raised while its condition is not known', () => {
		expect(layOut(input({ steps: w, conditions: { w: 'not_known' } })).occurrences).toEqual([]);
		const again = { close: { w: done('2027-06-11') }, today: '2027-06-18' };
		const r = layOut(feed(raise(), { ...again, conditions: { w: 'not_known' } }));
		expect(r.occurrences).toHaveLength(1);
	});

	it('stays on the day it was raised while its condition holds', () => {
		const r = layOut(feed(raise(), { today: '2027-06-13' }));
		expect(dates(r)).toEqual([['w', '2027-06-10', '2027-06-10', '2027-06-16']]);
		expect(r.occurrences[0]).toMatchObject({ remove: false, basis: { overdue: true } });
		expect(r.occurrences[0].lines[0].on).toBe('2027-06-13');
	});

	it('stays when its condition stops, if something in it is already done', () => {
		const r = layOut(
			feed(raise(), {
				conditions: { w: 'does_not_hold' },
				close: { w: line('w-item', { state: 'done', doneOn: '2027-06-10' }) }
			})
		);
		expect(r.occurrences).toHaveLength(1);
		expect(r.occurrences[0].remove).toBe(false);
	});

	it('is counted from at its latest, and leaves what follows it undated until it is raised', () => {
		const steps = [...w, step('x', { kind: 'after', stepId: 'w', minDays: 5, maxDays: 9 })];
		expect(layOut(input({ steps })).undated).toEqual([{ stepId: 'x', reason: 'follows_undated' }]);
		const first = layOut(input({ today: '2027-06-10', steps, conditions: { w: 'holds' } }));
		expect(of(first, 'x').expectedOn).toBe('2027-06-15');
		const second = layOut(feed(first, { close: { w: done('2027-06-11') }, today: '2027-06-18' }));
		expect(of(second, 'x').expectedOn).toBe('2027-06-23');
		const stopped = layOut(feed(first, { conditions: {} }));
		expect(stopped.undated).toEqual([{ stepId: 'x', reason: 'follows_undated' }]);
	});
});

describe('steps that cannot be dated', () => {
	it('reports a step with no event, and those that follow it, and lays out the rest', () => {
		const r = layOut({
			...base,
			events: {},
			steps: [...chain, step('d', { kind: 'date', on: '03-01', windowDays: 14 })]
		});
		expect(r.undated).toEqual([
			{ stepId: 's1', reason: 'no_event' },
			{ stepId: 's2', reason: 'follows_undated' },
			{ stepId: 's3', reason: 'follows_undated' }
		]);
		expect(r.occurrences.map((o) => o.stepId)).toEqual(['d']);
	});

	it('leaves a step undated when it names a later one', () => {
		const r = layOut({ ...base, steps: [chain[1], chain[0]] });
		expect(r.undated).toEqual([{ stepId: 's2', reason: 'follows_undated' }]);
		expect(r.occurrences.map((o) => o.stepId)).toEqual(['s1']);
	});

	it('keeps a step that is done or was moved by hand when its event is gone', () => {
		const closed = layOut({ ...after(base, { s1: done('2027-03-03') }), events: {} });
		expect(closed.undated).toEqual([]);
		expect(of(closed, 's2').expectedOn).toBe('2027-03-31');
		const moved = layOut({
			...after(base, { s1: pinned('2027-03-05', '2027-03-08') }),
			events: {}
		});
		expect(moved.undated).toEqual([]);
		expect(dates(moved)[0]).toEqual(['s1', '2027-03-05', '2027-03-05', '2027-03-08']);
		expect(moved.occurrences[0].basis).not.toHaveProperty('from');
		expect(of(moved, 's2').expectedOn).toBe('2027-04-02');
	});
});

describe('what is stored', () => {
	it('gives a closed step back as it was, whatever its event does since', () => {
		const given = after(after(base, { s1: pinned('2027-02-26', '2027-03-08') }), {
			s1: done('2027-03-03')
		});
		const r = layOut({
			...given,
			today: '2027-06-01',
			events: { [soil]: { expected: '2027-02-24', actual: '2027-03-20', expectedBy: null } }
		});
		expect(r.occurrences[0]).toEqual({
			stepId: 's1',
			number: 1,
			expectedOn: '2027-02-26',
			dueStart: '2027-02-26',
			dueEnd: '2027-03-08',
			basis: { trigger: 'milestone', byHand: false, overdue: false, movedDays: 2 },
			remove: false,
			due: false,
			lapsed: false,
			lines: [
				{ itemId: 's1-item', subject: 'front', on: '2027-03-03', leftOut: false, findings: [] }
			]
		});
		expect(r.occurrences[0].basis).not.toHaveProperty('from');
	});

	it('does not return a step that is no longer in the program', () => {
		const given = after(base, { s1: done('2027-03-03') });
		const r = layOut({
			...given,
			steps: [step('d', { kind: 'date', on: '03-01', windowDays: 14 })]
		});
		expect(r.occurrences.map((o) => o.stepId)).toEqual(['d']);
		expect(r.undated).toEqual([]);
	});

	it('places each line of an open step, in item order then subject order', () => {
		const steps = [
			step(
				'd',
				{ kind: 'date', on: '03-01', windowDays: 14 },
				{ fert: ['front', 'back'], lime: ['side', 'front'] }
			)
		];
		const given = after(input({ steps }), {
			d: (o) =>
				line(
					'lime',
					{ state: 'skipped' },
					'side'
				)(line('fert', { state: 'done', doneOn: '2027-02-27' }, 'back')(o))
		});
		const placed = (today: PlainDate) =>
			layOut({ ...given, today }).occurrences[0].lines.map((l) => [l.itemId, l.subject, l.on]);
		expect(placed('2027-02-28')).toEqual([
			['fert', 'front', '2027-03-01'],
			['fert', 'back', '2027-02-27'],
			['lime', 'front', '2027-03-01']
		]);
		expect(placed('2027-03-04').map((l) => l[2])).toEqual([
			'2027-03-04',
			'2027-02-27',
			'2027-03-04'
		]);
	});

	it('leaves a line not done in a closed step on the day the step was expected', () => {
		const given = after(base, {
			s1: (o) => ({ ...o, state: 'done', closedOn: '2027-03-03' })
		});
		expect(layOut({ ...given, today: '2027-06-01' }).occurrences[0].lines[0].on).toBe('2027-02-24');
	});
});

describe('the rules along the timeline', () => {
	const why = { reason: 'r', sourceUrl: 'https://example.com' };
	const limit: Rule = {
		kind: 'limit',
		key: 'n:front',
		measure: 'n',
		subject: 'front',
		max: 4,
		...why
	};
	const feeding: Rule = {
		kind: 'window',
		key: 'feed:front',
		tag: 'nitrogen',
		subject: 'front',
		from: '05-01',
		to: '08-15',
		...why
	};
	const total = { ruleKey: 'n:front', subject: 'front', max: 4 };

	/** A step on a day of the year, whose items each feed the front by so much. */
	function feedStep(id: string, on: string, items: Record<string, number>): StepIn {
		const describe = (label: string, amount: number): ItemFacts => ({
			label,
			subjects: ['front'],
			tags: amount > 0 ? ['nitrogen'] : [],
			contributions: [{ measure: 'n', subject: 'front', amount }]
		});
		return {
			id,
			trigger: { kind: 'date', on, windowDays: 14 },
			items: Object.entries(items).map(([item, amount]) => ({
				id: item,
				facts: describe(item, amount)
			}))
		};
	}

	it('leaves out an overdue feeding once its window has closed', () => {
		const given = input({ steps: [feedStep('f', '07-20', { fert: 1 })], rules: [feeding] });
		expect(layOut({ ...given, today: '2027-08-15' }).occurrences[0].lines[0].leftOut).toBe(false);
		const r = layOut({ ...given, today: '2027-09-01' });
		expect(r.occurrences[0].expectedOn).toBe('2027-07-20');
		expect(r.occurrences[0].lines[0]).toMatchObject({
			on: '2027-09-01',
			leftOut: true,
			findings: [
				{
					itemId: 'fert',
					figures: { on: '2027-09-01', from: '2027-05-01', to: '2027-08-15' }
				}
			]
		});
	});

	it('dates a step though one of its lines is left out, and the step after it', () => {
		const steps = [
			feedStep('f', '09-01', { fert: 1, lime: 0 }),
			step('next', { kind: 'after', stepId: 'f', minDays: 10, maxDays: 20 })
		];
		const r = layOut(input({ steps, rules: [feeding] }));
		expect(r.undated).toEqual([]);
		expect(dates(r).map((d) => d[1])).toEqual(['2027-09-01', '2027-09-11']);
		expect(r.occurrences[0].lines.map((l) => l.leftOut)).toEqual([true, false]);
	});

	it('does not count or flag a line left behind when its step closed', () => {
		const steps = [
			feedStep('f', '05-01', { done: 1, left: 3 }),
			feedStep('g', '06-01', { later: 3 })
		];
		const moduleFindings: Finding[] = [
			{
				ruleKey: 'label',
				kind: 'module',
				effect: 'left_out',
				itemId: 'left',
				subject: 'front',
				figures: {},
				kept: false,
				...why
			}
		];
		const given = after(input({ steps, rules: [limit], moduleFindings }), {
			f: (o) => ({
				...line('done', { state: 'done', doneOn: '2027-05-03' })(o),
				state: 'done',
				closedOn: '2027-05-03'
			})
		});
		const r = layOut(given);
		expect(of(r, 'f').lines).toEqual([
			{ itemId: 'done', subject: 'front', on: '2027-05-03', leftOut: false, findings: [] },
			{ itemId: 'left', subject: 'front', on: '2027-05-01', leftOut: false, findings: [] }
		]);
		expect(of(r, 'g').lines[0].leftOut).toBe(false);
		expect(r.totals).toEqual([{ ...total, applied: 1, planned: 4 }]);
	});

	it('takes lines on one day in the order of their steps', () => {
		const steps = [feedStep('z', '05-01', { z: 3 }), feedStep('a', '05-01', { a: 3 })];
		const r = layOut(input({ steps, rules: [limit] }));
		expect(r.occurrences.map((o) => o.lines[0].leftOut)).toEqual([false, true]);
	});

	it('does not count an occurrence that is about to be taken away', () => {
		const w: StepIn = {
			...feedStep('w', '01-01', { rescue: 3 }),
			trigger: {
				kind: 'whenever',
				measure: 'rain',
				lookbackDays: 21,
				aggregate: 'sum',
				below: 2.5,
				windowDays: 7,
				restDays: 7
			}
		};
		const steps = [w, feedStep('f', '06-01', { fert: 3 })];
		const raised = layOut(input({ steps, rules: [limit], conditions: { w: 'holds' } }));
		expect(of(raised, 'f').lines[0].leftOut).toBe(true);
		const r = layOut(feed(raised, { conditions: {} }));
		expect(of(r, 'w').remove).toBe(true);
		expect(of(r, 'f').lines[0].leftOut).toBe(false);
		expect(r.totals[0].planned).toBe(3);
	});

	it('still counts what was done in a step that has lost its day', () => {
		const fed = feedStep('e', '01-01', { early: 3, more: 1 });
		const steps: StepIn[] = [
			{ ...fed, trigger: chain[0].trigger },
			feedStep('f', '06-01', { fert: 3 })
		];
		const given = after(
			{ ...base, steps, rules: [limit] },
			{
				e: line('early', { state: 'done', doneOn: '2027-02-20' })
			}
		);
		const r = layOut({ ...given, events: {} });
		expect(r.occurrences.map((o) => o.stepId)).toEqual(['f']);
		expect(r.occurrences[0].lines[0].leftOut).toBe(true);
		expect(r.totals).toEqual([{ ...total, applied: 3, planned: 3 }]);
	});

	describe('a done line whose program has changed since', () => {
		const own: ItemFacts = {
			label: 'early',
			subjects: ['front'],
			tags: ['nitrogen'],
			contributions: [{ measure: 'n', subject: 'front', amount: 3 }]
		};
		const early = feedStep('e', '02-01', { early: 2, more: 0 });
		const later = feedStep('f', '06-01', { fert: 1.5 });
		/** Laid out again with other steps, once the early item is done with these facts of its own. */
		const check = (steps: StepIn[], facts?: ItemFacts) => {
			const given = after(input({ steps: [early, later], rules: [limit] }), {
				e: (o) => done('2027-02-01')(line('early', { facts })(o))
			});
			const r = layOut({ ...given, steps });
			return { leftOut: of(r, 'f').lines[0].leftOut, applied: r.totals[0].applied };
		};

		it('counts by its own facts when its item or its whole step is gone', () => {
			const withoutItem = { ...early, items: early.items.slice(1) };
			expect(check([withoutItem, later], own)).toEqual({ leftOut: true, applied: 3 });
			expect(check([later], own)).toEqual({ leftOut: true, applied: 3 });
		});

		it('counts by its own facts when its item no longer goes on that subject', () => {
			const moved = structuredClone(early);
			moved.items[0].facts = { ...own, subjects: ['back'], contributions: [] };
			expect(check([moved, later], own)).toEqual({ leftOut: true, applied: 3 });
		});

		it('counts by its own facts over what its item says now', () => {
			expect(check([early, later], own)).toEqual({ leftOut: true, applied: 3 });
		});

		it('counts by its item’s facts when it has none of its own', () => {
			expect(check([early, later])).toEqual({ leftOut: false, applied: 2 });
		});
	});

	describe('a step with nothing due', () => {
		const round5: Trigger = { kind: 'after', stepId: 'r4', minDays: 28, maxDays: 42 };
		const rounds = [feedStep('r4', '08-10', { fert: 1 }), step('r5', round5)];
		const season = input({ steps: rounds, rules: [feeding] });
		const keepFert = [{ itemId: 'fert', ruleKey: 'feed:front', subject: 'front' }];

		it('does not hold up the step after it once its window has closed', () => {
			const before = layOut({ ...season, today: '2027-08-14' });
			expect(of(before, 'r4').due).toBe(true);
			expect(of(before, 'r5').expectedOn).toBe('2027-09-11');

			for (const today of ['2027-08-20', '2027-11-20']) {
				const r = layOut(feed(before, { today }));
				expect(of(r, 'r4')).toMatchObject({
					due: false,
					lapsed: false,
					lines: [{ leftOut: true }]
				});
				expect(of(r, 'r5')).toMatchObject({
					expectedOn: '2027-09-07',
					due: true,
					basis: { from: { stepId: 'r4', date: '2027-08-10', happened: false } }
				});
				expect(layOut(feed(r))).toEqual(r);
			}
		});

		it('is counted from as any open step is once its item is kept', () => {
			const dropped = layOut({ ...season, today: '2027-08-20' });
			const kept = layOut(feed(dropped, { choices: keepFert }));
			expect(of(kept, 'r4').due).toBe(true);
			expect(of(kept, 'r5').expectedOn).toBe('2027-09-17');
			const later = layOut(feed(kept, { today: '2027-08-25' }));
			expect(of(later, 'r5').expectedOn).toBe('2027-09-22');
		});

		it('counts from its latest done line when it is partly done', () => {
			const steps = [feedStep('r4', '08-10', { fert: 1, lime: 0, iron: 0 }), rounds[1]];
			const given = after(input({ steps, rules: [feeding], today: '2027-08-14' }), {
				r4: (o) =>
					line('iron', { state: 'done', doneOn: '2027-08-12' })(
						line('lime', { state: 'done', doneOn: '2027-08-13' })(o)
					)
			});
			expect(of(layOut(given), 'r5').expectedOn).toBe('2027-09-11');
			const r = layOut({ ...given, today: '2027-11-20' });
			expect(of(r, 'r4').due).toBe(false);
			expect(of(r, 'r5')).toMatchObject({
				expectedOn: '2027-09-10',
				basis: { from: { stepId: 'r4', date: '2027-08-13', happened: true } }
			});
		});

		it('counts from the day a named item was done, as once it is closed', () => {
			const r4 = feedStep('r4', '08-10', { fert: 1, lime: 0 });
			// The window is for the front only, so what is left of it is left out there.
			r4.items[0].facts.subjects = ['front', 'back'];
			const steps = [r4, { ...rounds[1], trigger: { ...round5, itemId: 'fert' } }];
			const given = after(input({ steps, rules: [feeding], today: '2027-08-14' }), {
				r4: (o) =>
					line(
						'fert',
						{ state: 'done', doneOn: '2027-08-12' },
						'back'
					)(line('lime', { state: 'done', doneOn: '2027-08-13' })(o))
			});
			expect(of(layOut({ ...given, today: '2027-11-20' }), 'r5').expectedOn).toBe('2027-09-09');
		});

		it('lets each step after it be judged on the day it then has', () => {
			// Five weeks after today would be past the window, and after Round 4 it is not.
			const fall: Rule = { ...feeding, key: 'fall:front', tag: 'fall', from: '09-01', to: '09-20' };
			const r5 = step('r5', round5, { lime: ['front'] });
			r5.items[0].facts.tags = ['fall'];
			const steps = [rounds[0], r5, step('r6', { ...round5, stepId: 'r5' })];
			const r = layOut(input({ steps, rules: [feeding, fall], today: '2027-09-10' }));
			expect(r.occurrences.map((o) => [o.stepId, o.expectedOn, o.due])).toEqual([
				['r4', '2027-08-10', false],
				['r5', '2027-09-07', true],
				['r6', '2027-10-08', true]
			]);
		});

		it('does not hold up the rest through a whole row of them', () => {
			const again = { kind: 'after' as const, minDays: 7, maxDays: 14 };
			const steps = [
				rounds[0],
				{ ...feedStep('r5', '01-01', { more: 1 }), trigger: { ...again, stepId: 'r4' } },
				step('r6', { ...again, stepId: 'r5' })
			];
			const r = layOut(input({ steps, rules: [feeding], today: '2027-11-20' }));
			expect(r.occurrences.map((o) => [o.expectedOn, o.due])).toEqual([
				['2027-08-10', false],
				['2027-08-17', false],
				['2027-08-24', true]
			]);
		});

		it('counts from its day when it has nothing in it at all', () => {
			const steps = [step('r4', rounds[0].trigger, {}), rounds[1]];
			const r = layOut(input({ steps, today: '2027-11-20' }));
			expect(of(r, 'r4')).toMatchObject({ due: false, lines: [] });
			expect(of(r, 'r5').expectedOn).toBe('2027-09-07');
		});

		it('counts from where it was put by hand', () => {
			const given = after(season, { r4: pinned('2027-09-01', '2027-09-03') });
			const r = layOut({ ...given, today: '2027-11-20' });
			expect(of(r, 'r4').due).toBe(false);
			expect(of(r, 'r5').expectedOn).toBe('2027-09-29');
		});

		it('lapses once its year is over, unless it was put there by hand', () => {
			const today = '2028-01-05';
			const given = after(season, {});
			expect(of(layOut({ ...given, today: '2027-12-31' }), 'r4').lapsed).toBe(false);
			const over = layOut({ ...given, today });
			expect(over.occurrences.map((o) => [o.stepId, o.due, o.lapsed])).toEqual([
				['r4', false, true],
				['r5', true, false]
			]);
			expect(of(layOut({ ...given, today, choices: keepFert }), 'r4').lapsed).toBe(false);
			const moved = after(season, { r4: pinned('2027-09-01', '2027-09-03') });
			expect(of(layOut({ ...moved, today }), 'r4').lapsed).toBe(false);
			const closed = after(season, { r4: skipped('2027-08-10') });
			expect(of(layOut({ ...closed, today }), 'r4').lapsed).toBe(false);
		});

		/** What a layout makes of each step: its day, and whether it is due or has lapsed. */
		const outcome = (r: LayoutResult) =>
			r.occurrences.map((o) => [o.stepId, o.expectedOn, o.due, o.lapsed]);

		it('lapses though the new year has room for it under a yearly limit', () => {
			const steps = [feedStep('r1', '04-01', { spring: 4 }), ...rounds];
			const given = after(input({ steps, rules: [limit] }), { r1: done('2027-04-01') });
			const atEnd = layOut({ ...given, today: '2027-12-31' });
			expect(outcome(atEnd)).toEqual([
				['r1', '2027-04-01', false, false],
				['r4', '2027-08-10', false, false],
				['r5', '2027-09-07', true, false]
			]);
			const r = layOut({ ...given, today: '2028-01-01' });
			expect(outcome(r)).toEqual([
				['r1', '2027-04-01', false, false],
				['r4', '2027-08-10', false, true],
				['r5', '2027-09-07', true, false]
			]);
			// It is closed with what left it out.
			expect(of(r, 'r4').lines).toEqual(of(atEnd, 'r4').lines);
			expect(r.totals).toEqual([{ ...total, applied: 4, planned: 4 }]);
		});

		it('lapses though its window is open again as the new year starts', () => {
			const open = { ...feeding, from: '01-01' };
			const r = layOut({ ...season, rules: [open], today: '2028-01-01' });
			expect(outcome(r)).toEqual([
				['r4', '2027-08-10', false, true],
				['r5', '2027-09-07', true, false]
			]);
		});

		it('lapses when what another run still planned at the end of its year left it out', () => {
			const entry = {
				subject: 'front',
				tags: [],
				contributions: [{ measure: 'n', amount: 4 }],
				planned: true,
				expectedOn: '2027-06-01'
			};
			const check = (today: PlainDate) =>
				of(layOut({ ...season, rules: [limit], today, entries: [{ ...entry, on: today }] }), 'r4');
			expect(check('2027-12-31')).toMatchObject({ due: false, lapsed: false });
			expect(check('2028-01-01')).toMatchObject({ due: false, lapsed: true });
		});

		it('does not lapse when something in it was due as its year ended', () => {
			const late = { ...feeding, from: '05-01', to: '12-31' };
			const r = layOut({ ...season, rules: [late], today: '2028-01-05' });
			expect(of(r, 'r4')).toMatchObject({ due: false, lapsed: false });
		});
	});

	it('asks whether two items go together only within one step', () => {
		const steps = [feedStep('f', '05-01', { a: 1, b: 1 }), feedStep('g', '05-01', { c: 1 })];
		const pairs: [string, string][] = [
			['a', 'b'],
			['a', 'c']
		];
		const r = layOut(input({ steps, pairs }));
		const others = r.occurrences.flatMap((o) =>
			o.lines.map((l) => [l.itemId, l.findings.map((f) => f.otherItemId)])
		);
		expect(others).toEqual([
			['a', []],
			['b', ['a']],
			['c', []]
		]);
	});
});

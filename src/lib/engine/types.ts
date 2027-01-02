/** What the parts of the task engine say to each other. */
import type { PlainDate } from '../dates';

export type Trigger =
	| { kind: 'date'; on: string; windowDays: number } // on: 'MM-DD'
	| {
			kind: 'event';
			series: string;
			edge: 'start' | 'end';
			offsetDays: number;
			beforeDays: number;
			afterDays: number;
	  }
	| {
			kind: 'milestone';
			measure: string;
			direction: 'rises' | 'falls';
			value: number;
			beforeDays: number;
			afterDays: number;
			fallback?: string;
	  }
	| { kind: 'after'; stepId: string; itemId?: string; minDays: number; maxDays: number }
	| {
			kind: 'whenever';
			measure: string;
			lookbackDays: number;
			aggregate: 'sum' | 'mean';
			below?: number;
			above?: number;
			windowDays: number;
			restDays: number;
	  };

export type ItemFacts = {
	label: string;
	subjects: string[];
	tags: string[];
	contributions: { measure: string; subject: string; amount: number }[];
};

type RuleBase = { key: string; reason: string; sourceUrl: string };
export type Rule =
	| (RuleBase & { kind: 'limit'; measure: string; subject: string; max: number; min?: number })
	// 'MM-DD'; may wrap the year's end.
	| (RuleBase & { kind: 'window'; tag: string; subject: string; from: string; to: string })
	| (RuleBase & { kind: 'gap'; tag: string; afterTag: string; subject: string; minDays: number })
	| (RuleBase & {
			kind: 'together';
			tagA: string;
			tagB: string;
			sameDay?: 'yes' | 'no';
			sameMix?: 'yes' | 'no';
			note?: string;
	  });

export type Finding = {
	ruleKey: string;
	kind: Rule['kind'] | 'module';
	effect: 'left_out' | 'warning' | 'note';
	itemId: string;
	subject: string;
	otherItemId?: string;
	reason: string;
	sourceUrl: string;
	note?: string;
	figures: Record<string, number | string>;
	kept: boolean;
};
export type Entry = {
	on: PlainDate;
	subject: string;
	tags: string[];
	contributions: { measure: string; amount: number }[];
	planned?: boolean; // still to do, in another run
	expectedOn?: PlainDate; // of a planned one, which is past when it is overdue and `on` is today
};
export type Choice = { itemId: string; ruleKey: string; subject: string };

export type LineIn = {
	itemId: string;
	subject: string;
	state: 'todo' | 'done' | 'skipped';
	doneOn: PlainDate | null;
	facts?: ItemFacts; // as they were on the day it was done
};
export type OccurrenceIn = {
	stepId: string;
	number: number;
	state: 'open' | 'done' | 'skipped';
	closedOn: PlainDate | null;
	expectedOn: PlainDate;
	dueStart: PlainDate;
	dueEnd: PlainDate;
	baselineExpectedOn: PlainDate;
	pinned: boolean;
	lines: LineIn[];
};
export type StepIn = { id: string; trigger: Trigger; items: { id: string; facts: ItemFacts }[] };
/** Not known is when a day it looks back over has no reading, since that day could decide it. */
export type Condition = 'holds' | 'does_not_hold' | 'not_known';
export type LayoutInput = {
	season: number;
	today: PlainDate;
	steps: StepIn[];
	// By series, for this season.
	events: Record<
		string,
		{
			expected: PlainDate;
			actual: PlainDate | null;
			expectedBy: 'forecast' | 'history' | 'fallback' | null;
		}
	>;
	occurrences: OccurrenceIn[];
	// By step id, for 'whenever'. One that is not given does not hold.
	conditions: Record<string, Condition>;
	rules: Rule[];
	choices: Choice[];
	entries: Entry[]; // outside any program, and other runs
	pairs: [string, string][];
	moduleFindings: Finding[];
};
export type Basis = {
	trigger: Trigger['kind'];
	byHand: boolean;
	overdue: boolean;
	movedDays: number;
	from?: {
		series?: string;
		stepId?: string;
		itemId?: string;
		date: PlainDate;
		happened: boolean;
		expectedBy?: 'forecast' | 'history' | 'fallback';
	};
};
export type LineOut = {
	itemId: string;
	subject: string;
	on: PlainDate;
	leftOut: boolean;
	findings: Finding[];
};
export type OccurrenceOut = {
	stepId: string;
	number: number;
	expectedOn: PlainDate;
	dueStart: PlainDate;
	dueEnd: PlainDate;
	basis: Basis;
	remove: boolean;
	/** Whether it is open with a line still to do that is not left out. */
	due: boolean;
	/** Whether its year ended with nothing in it due. It is then as it was that day, and is to be closed. */
	lapsed: boolean;
	lines: LineOut[];
};
export type Total = {
	ruleKey: string;
	subject: string;
	applied: number;
	planned: number;
	max: number;
	min?: number;
};
export type LayoutResult = {
	occurrences: OccurrenceOut[];
	undated: { stepId: string; reason: 'no_event' | 'follows_undated' }[];
	totals: Total[];
};

// Every table, for Drizzle and its migrations. Better Auth's are generated in their own file.
import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	customType,
	date,
	doublePrecision,
	foreignKey,
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	text,
	timestamp,
	unique
} from 'drizzle-orm/pg-core';
import type { Basis, Finding, ItemFacts, Trigger } from '../../engine/types';
import { user } from './auth.schema';

export * from './auth.schema';

/** An invitation to join the household. The token itself is never stored. */
export const invite = pgTable('invite', {
	id: text('id').primaryKey(),
	tokenHash: text('token_hash').notNull().unique(),
	createdBy: text('created_by')
		.notNull()
		.references(() => user.id),
	expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
	acceptedAt: timestamp('accepted_at', { withTimezone: true }),
	// A removed member leaves the invite behind, as used.
	acceptedBy: text('accepted_by').references(() => user.id, { onDelete: 'set null' })
});

/** The yard profile: one row, for the whole install. */
export const yard = pgTable(
	'yard',
	{
		id: integer('id').primaryKey(),
		name: text('name').notNull(),
		placeName: text('place_name').notNull(),
		latitude: doublePrecision('latitude').notNull(),
		longitude: doublePrecision('longitude').notNull(),
		timeZone: text('time_zone').notNull(),
		hardinessZone: text('hardiness_zone').notNull(),
		// 'MM-DD': a day that comes round each year, so not a date column.
		lastSpringFrost: text('last_spring_frost').notNull(),
		firstFallFrost: text('first_fall_frost').notNull(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull()
	},
	(table) => [check('yard_single_row', sql`${table.id} = 1`)]
);

/** A named place in the yard. An archived one is kept, for what points at it. */
export const area = pgTable('area', {
	id: text('id').primaryKey(),
	name: text('name').notNull(),
	kind: text('kind', { enum: ['lawn', 'bed', 'planting'] }).notNull(),
	notes: text('notes').notNull(),
	archivedAt: timestamp('archived_at', { withTimezone: true })
});

/** A span of days in the yard. The actual dates stay empty until someone confirms them. */
export const event = pgTable(
	'event',
	{
		id: text('id').primaryKey(),
		kind: text('kind', {
			enum: ['last_spring_frost', 'first_fall_frost', 'custom', 'milestone']
		}).notNull(),
		title: text('title').notNull(),
		subjectType: text('subject_type', { enum: ['yard', 'area'] }).notNull(),
		subjectId: text('subject_id').references(() => area.id),
		expectedStart: date('expected_start', { mode: 'string' }).notNull(),
		expectedEnd: date('expected_end', { mode: 'string' }).notNull(),
		actualStart: date('actual_start', { mode: 'string' }),
		actualEnd: date('actual_end', { mode: 'string' }),
		// The year a frost event or a milestone is for. Events people add have none, so never clash below.
		year: integer('year'),
		// Tells one year's milestones apart. Empty for every other kind, so frost events still clash.
		series: text('series').notNull().default(''),
		// The reading a milestone waits for.
		watch: jsonb('watch').$type<{ measure: string; direction: 'rises' | 'falls'; value: number }>(),
		// Who gave the actual dates, so that the engine never changes what a person said.
		actualBy: text('actual_by', { enum: ['engine', 'hand'] }),
		// What a milestone's expected date rests on.
		expectedBy: text('expected_by', { enum: ['forecast', 'history', 'fallback'] }),
		// The usual 'MM-DD' a module gave for a milestone, kept for when nothing else says.
		fallback: text('fallback')
	},
	(table) => [
		unique('event_series_year').on(table.kind, table.series, table.year),
		// What happened, or else what is expected, cannot end before it starts.
		check(
			'event_span_ordered',
			sql`coalesce(${table.actualEnd}, ${table.expectedEnd}) >= coalesce(${table.actualStart}, ${table.expectedStart})`
		)
	]
);

/** One thing to do in the yard. */
export const task = pgTable(
	'task',
	{
		id: text('id').primaryKey(),
		title: text('title').notNull(),
		notes: text('notes').notNull(),
		areaId: text('area_id').references(() => area.id),
		dueStart: date('due_start', { mode: 'string' }).notNull(),
		dueEnd: date('due_end', { mode: 'string' }).notNull(),
		status: text('status', { enum: ['todo', 'done', 'skipped'] }).notNull(),
		origin: text('origin', { enum: ['manual', 'rule', 'ai'] }).notNull(),
		sourceUrl: text('source_url'),
		// The anchor: an event's edge the window is worked out from. All four, or none.
		anchorEventId: text('anchor_event_id').references(() => event.id),
		anchorEdge: text('anchor_edge', { enum: ['start', 'end'] }),
		anchorOffsetDays: integer('anchor_offset_days'),
		anchorWindowDays: integer('anchor_window_days'),
		// Rescheduled by hand, so it no longer moves with its event.
		pinned: boolean('pinned').notNull().default(false),
		completedOn: date('completed_on', { mode: 'string' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull()
	},
	(table) => [
		check('task_window_ordered', sql`${table.dueEnd} >= ${table.dueStart}`),
		check(
			'task_anchor_whole',
			sql`num_nonnulls(${table.anchorEventId}, ${table.anchorEdge}, ${table.anchorOffsetDays}, ${table.anchorWindowDays}) in (0, 4)`
		),
		index('task_anchor_event').on(table.anchorEventId),
		index('task_due').on(table.dueStart)
	]
);

/**
 * A record that something was done. It copies what it needs of the actor and the task, so it still
 * reads after either is gone.
 */
export const logEntry = pgTable(
	'log_entry',
	{
		id: text('id').primaryKey(),
		// Orders entries written at the same instant.
		sequence: integer('sequence').generatedAlwaysAsIdentity(),
		taskId: text('task_id').references(() => task.id, { onDelete: 'set null' }),
		taskTitle: text('task_title').notNull(),
		action: text('action', { enum: ['done', 'skipped', 'reopened'] }).notNull(),
		actorType: text('actor_type', { enum: ['user', 'api_key', 'system'] }).notNull(),
		actorId: text('actor_id'),
		actorName: text('actor_name').notNull(),
		occurredOn: date('occurred_on', { mode: 'string' }).notNull(),
		details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull()
	},
	(table) => [index('log_entry_task').on(table.taskId)]
);

/** Soil temperature on one day, at one depth, as one source gave it. In degrees Celsius. */
export const soilReading = pgTable(
	'soil_reading',
	{
		date: date('date', { mode: 'string' }).notNull(),
		depthCm: integer('depth_cm').notNull(),
		source: text('source', { enum: ['open-meteo', 'agromonitoring'] }).notNull(),
		meanC: doublePrecision('mean_c').notNull(),
		minC: doublePrecision('min_c').notNull(),
		maxC: doublePrecision('max_c').notNull(),
		fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull()
	},
	(table) => [primaryKey({ columns: [table.date, table.depthCm, table.source] })]
);

/** Rain on one day, as one source gave it. In millimeters. */
export const rainReading = pgTable(
	'rain_reading',
	{
		date: date('date', { mode: 'string' }).notNull(),
		source: text('source', { enum: ['open-meteo'] }).notNull(),
		totalMm: doublePrecision('total_mm').notNull(),
		fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull()
	},
	(table) => [primaryKey({ columns: [table.date, table.source] })]
);

/** One soil temperature Agromonitoring gave, at 10 cm. In degrees Celsius. */
export const agroSample = pgTable('agro_sample', {
	at: timestamp('at', { withTimezone: true }).primaryKey(),
	t10C: doublePrecision('t10_c').notNull()
});

/** The household's Agromonitoring account: one row, for the whole install. */
export const agromonitoring = pgTable(
	'agromonitoring',
	{
		id: integer('id').primaryKey(),
		apiKey: text('api_key').notNull(),
		// The yard's shape as registered there. Empty until it has been.
		polygonId: text('polygon_id'),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull()
	},
	(table) => [check('agromonitoring_single_row', sql`${table.id} = 1`)]
);

// Drizzle's own jsonb parses what it reads a second time, which turns the text "12" into the number.
const jsonValue = customType<{ data: unknown; driverData: unknown }>({
	dataType: () => 'jsonb',
	toDriver: (value) => JSON.stringify(value)
});

/** One piece of reference data: bundled with the app, or added by a user. Never deleted. */
export const catalogEntry = pgTable(
	'catalog_entry',
	{
		kind: text('kind').notNull(),
		slug: text('slug').notNull(),
		origin: text('origin', { enum: ['bundled', 'user'] }).notNull(),
		data: jsonb('data').$type<Record<string, unknown>>().notNull(),
		contentHash: text('content_hash').notNull(),
		// A bundled entry whose file has gone. Records may still point at it.
		retiredAt: timestamp('retired_at', { withTimezone: true })
	},
	(table) => [primaryKey({ columns: [table.kind, table.slug] })]
);

/** A household's own value for one field of a bundled entry. */
export const catalogOverride = pgTable(
	'catalog_override',
	{
		kind: text('kind').notNull(),
		slug: text('slug').notNull(),
		field: text('field').notNull(),
		value: jsonValue('value').notNull(),
		// The bundled field's value when the override was made, hashed.
		baseHash: text('base_hash').notNull(),
		// Set while the bundled value differs from that.
		flaggedAt: timestamp('flagged_at', { withTimezone: true })
	},
	(table) => [
		primaryKey({ columns: [table.kind, table.slug, table.field] }),
		foreignKey({
			columns: [table.kind, table.slug],
			foreignColumns: [catalogEntry.kind, catalogEntry.slug]
		})
	]
);

/** What a module keeps to be done over a season, about the whole yard or one area. */
export const program = pgTable('program', {
	id: text('id').primaryKey(),
	module: text('module').notNull(),
	name: text('name').notNull(),
	subjectType: text('subject_type', { enum: ['yard', 'area'] }).notNull(),
	subjectId: text('subject_id').references(() => area.id),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
	archivedAt: timestamp('archived_at', { withTimezone: true })
});

/** One step of a program. A removed one is kept, for the runs where something of it was done. */
export const programStep = pgTable('program_step', {
	id: text('id').primaryKey(),
	programId: text('program_id')
		.notNull()
		.references(() => program.id),
	position: integer('position').notNull(),
	title: text('title').notNull(),
	trigger: jsonb('trigger').$type<Trigger>().notNull(),
	notes: text('notes').notNull(),
	removedAt: timestamp('removed_at', { withTimezone: true })
});

/** One item of a step. Only its module reads the payload. */
export const programItem = pgTable('program_item', {
	id: text('id').primaryKey(),
	stepId: text('step_id')
		.notNull()
		.references(() => programStep.id),
	position: integer('position').notNull(),
	payload: jsonb('payload').$type<unknown>().notNull(),
	removedAt: timestamp('removed_at', { withTimezone: true })
});

/** A program in one calendar year. */
export const programRun = pgTable(
	'program_run',
	{
		id: text('id').primaryKey(),
		programId: text('program_id')
			.notNull()
			.references(() => program.id),
		season: integer('season').notNull()
	},
	(table) => [unique('program_run_season').on(table.programId, table.season)]
);

/** A step in a run: when it is due, why, and how it ended. */
export const occurrence = pgTable(
	'occurrence',
	{
		id: text('id').primaryKey(),
		runId: text('run_id')
			.notNull()
			.references(() => programRun.id),
		stepId: text('step_id')
			.notNull()
			.references(() => programStep.id),
		number: integer('number').notNull().default(1),
		expectedOn: date('expected_on', { mode: 'string' }).notNull(),
		dueStart: date('due_start', { mode: 'string' }).notNull(),
		dueEnd: date('due_end', { mode: 'string' }).notNull(),
		// The best-case dates it started with.
		baselineExpectedOn: date('baseline_expected_on', { mode: 'string' }).notNull(),
		baselineStart: date('baseline_start', { mode: 'string' }).notNull(),
		baselineEnd: date('baseline_end', { mode: 'string' }).notNull(),
		basis: jsonb('basis').$type<Basis>().notNull(),
		state: text('state', { enum: ['open', 'done', 'skipped'] }).notNull(),
		closedOn: date('closed_on', { mode: 'string' }),
		taskId: text('task_id')
			.unique()
			.references(() => task.id, { onDelete: 'set null' }),
		// The note on its last task, while it has none.
		taskNotes: text('task_notes')
	},
	(table) => [unique('occurrence_run_step_number').on(table.runId, table.stepId, table.number)]
);

/** An item in an occurrence, on one of its subjects. */
export const occurrenceLine = pgTable(
	'occurrence_line',
	{
		id: text('id').primaryKey(),
		occurrenceId: text('occurrence_id')
			.notNull()
			.references(() => occurrence.id, { onDelete: 'cascade' }),
		itemId: text('item_id')
			.notNull()
			.references(() => programItem.id),
		subject: text('subject').notNull(),
		position: integer('position').notNull(),
		payload: jsonb('payload').$type<unknown>().notNull(),
		state: text('state', { enum: ['todo', 'done', 'skipped'] }).notNull(),
		doneOn: date('done_on', { mode: 'string' }),
		details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
		findings: jsonb('findings').$type<Finding[]>().notNull().default([]),
		leftOut: boolean('left_out').notNull().default(false),
		// What the module said of the line on the day it was done.
		facts: jsonb('facts').$type<ItemFacts>()
	},
	(table) => [
		unique('occurrence_line_item_subject').on(table.occurrenceId, table.itemId, table.subject)
	]
);

/** Someone's choice to keep an item on a subject despite a rule. */
export const findingChoice = pgTable(
	'finding_choice',
	{
		id: text('id').primaryKey(),
		itemId: text('item_id')
			.notNull()
			.references(() => programItem.id),
		ruleKey: text('rule_key').notNull(),
		subject: text('subject').notNull(),
		actorType: text('actor_type', { enum: ['user', 'api_key', 'system'] }).notNull(),
		actorId: text('actor_id'),
		actorName: text('actor_name').notNull(),
		decidedAt: timestamp('decided_at', { withTimezone: true }).notNull()
	},
	(table) => [
		unique('finding_choice_item_rule_subject').on(table.itemId, table.ruleKey, table.subject)
	]
);

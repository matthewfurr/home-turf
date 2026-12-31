// Every table, for Drizzle and its migrations. Better Auth's are generated in their own file.
import { sql } from 'drizzle-orm';
import {
	check,
	date,
	doublePrecision,
	integer,
	pgTable,
	text,
	timestamp,
	unique
} from 'drizzle-orm/pg-core';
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
		kind: text('kind', { enum: ['last_spring_frost', 'first_fall_frost', 'custom'] }).notNull(),
		title: text('title').notNull(),
		subjectType: text('subject_type', { enum: ['yard', 'area'] }).notNull(),
		subjectId: text('subject_id').references(() => area.id),
		expectedStart: date('expected_start', { mode: 'string' }).notNull(),
		expectedEnd: date('expected_end', { mode: 'string' }).notNull(),
		actualStart: date('actual_start', { mode: 'string' }),
		actualEnd: date('actual_end', { mode: 'string' }),
		// The year a frost event is for. Events people add have none, so never clash below.
		year: integer('year')
	},
	(table) => [
		unique('event_kind_year').on(table.kind, table.year),
		// What happened, or else what is expected, cannot end before it starts.
		check(
			'event_span_ordered',
			sql`coalesce(${table.actualEnd}, ${table.expectedEnd}) >= coalesce(${table.actualStart}, ${table.expectedStart})`
		)
	]
);

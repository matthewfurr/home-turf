// Every table, for Drizzle and its migrations. Better Auth's are generated in their own file.
import { sql } from 'drizzle-orm';
import { check, doublePrecision, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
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

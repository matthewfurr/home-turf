// Every table, for Drizzle and its migrations. Better Auth's are generated in their own file.
import { pgTable, text, timestamp } from 'drizzle-orm/pg-core';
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

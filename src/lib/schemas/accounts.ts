import { z } from 'zod';
import { text } from './text';

/** How long an invite link can be used for. */
export const INVITE_DAYS = 7;

const email = z.string().trim().pipe(z.email('Enter an email address, like sam@example.com.'));

export const newAccountSchema = z.object({
	name: text().trim().min(1, 'Enter a name.').max(100, 'Use 100 characters or fewer.'),
	email,
	password: text().min(8, 'Use at least 8 characters.').max(128, 'Use 128 characters or fewer.')
});

export const signInSchema = z.object({
	email,
	password: text().min(1, 'Enter your password.')
});

export type NewAccount = z.infer<typeof newAccountSchema>;

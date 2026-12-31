import { z } from 'zod';

const email = z.string().trim().pipe(z.email('Enter an email address, like sam@example.com.'));

export const newAccountSchema = z.object({
	name: z.string().trim().min(1, 'Enter a name.').max(100, 'Use 100 characters or fewer.'),
	email,
	password: z.string().min(8, 'Use at least 8 characters.').max(128, 'Use 128 characters or fewer.')
});

export const signInSchema = z.object({
	email,
	password: z.string().min(1, 'Enter your password.')
});

export type NewAccount = z.infer<typeof newAccountSchema>;

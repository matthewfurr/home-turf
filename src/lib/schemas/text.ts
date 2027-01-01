// The one rule for text that reaches the database. Every text field and id takes it.
import { z } from 'zod';

export const UNSTORABLE_TEXT = 'Text cannot hold a NUL character or an unpaired surrogate.';

/** Postgres takes no NUL character, in text or in jsonb, and no half of a surrogate pair. */
export function isStorableText(value: string): boolean {
	return !value.includes('\0') && value.isWellFormed();
}

/**
 * Why a value, with everything inside it, cannot be stored, if it cannot. JSON takes nothing that
 * contains itself, or that is nested deeper than it can follow.
 */
export function unstorable(value: unknown): string | undefined {
	let badText = false;
	try {
		JSON.stringify(value, (key, child: unknown) => {
			badText ||= !isStorableText(key) || (typeof child === 'string' && !isStorableText(child));
			return child;
		});
	} catch {
		return 'Holds a value that cannot be stored.';
	}
	return badText ? UNSTORABLE_TEXT : undefined;
}

/** `z.string` that takes only what can be stored. `missing` is the message for no text at all. */
export function text(missing?: string) {
	return z.string(missing).refine(isStorableText, UNSTORABLE_TEXT);
}

export const MAX_TITLE = 120;
const missingTitle = 'Enter a title.';

/** What a task or an event is called. */
export const title = text(missingTitle)
	.trim()
	.min(1, missingTitle)
	.max(MAX_TITLE, `Use ${MAX_TITLE} characters or fewer.`);

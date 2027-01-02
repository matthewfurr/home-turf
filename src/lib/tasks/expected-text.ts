import type { YardEvent } from '../server/services/events';

/** A sentence about a date. With words after, the credit link for the weather data goes between. */
export type ExpectedText = { before: string; after: string | null };

/** What the date a milestone is expected on rests on. */
export function expectedText(by: NonNullable<YardEvent['expectedBy']>): ExpectedText {
	if (by === 'forecast') return { before: 'Expected from the', after: 'forecast.' };
	if (by === 'history') return { before: 'Expected from the', after: 'records of past years.' };
	return { before: 'Expected on the usual date for this yard.', after: null };
}

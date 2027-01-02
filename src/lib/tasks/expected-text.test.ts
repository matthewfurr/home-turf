import { expect, test } from 'vitest';
import { expectedText } from './expected-text';

test.each([
	['forecast', { before: 'Expected from the', after: 'forecast.' }],
	['history', { before: 'Expected from the', after: 'records of past years.' }],
	['fallback', { before: 'Expected on the usual date for this yard.', after: null }]
] as const)('says what a date expected by %s rests on', (by, said) => {
	expect(expectedText(by)).toEqual(said);
});

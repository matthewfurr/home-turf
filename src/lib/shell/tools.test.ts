import { expect, test } from 'vitest';
import { tools } from './tools';

test('launcher lists only built tools', () => {
	expect(tools.map((t) => t.href)).toEqual(['/week', '/calendar', '/settings']);
});

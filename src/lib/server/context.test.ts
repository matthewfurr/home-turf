import { describe, expect, test } from 'vitest';
import { AppError, requireOwner, type Actor, type Ctx } from './context';

const ctx = (actor: Actor): Ctx => ({ db: {} as Ctx['db'], actor, now: new Date(0) });

describe('requireOwner', () => {
	test('lets the owner through', () => {
		const owner: Actor = { type: 'user', id: 'u1', name: 'Sam', role: 'owner' };
		expect(() => requireOwner(ctx(owner))).not.toThrow();
	});

	test.each<[string, Actor]>([
		['a member', { type: 'user', id: 'u2', name: 'Jo', role: 'member' }],
		['an API key', { type: 'api_key', id: 'k1', name: 'Script' }],
		['the system', { type: 'system' }]
	])('refuses %s', (_, actor) => {
		let error: unknown;
		try {
			requireOwner(ctx(actor));
		} catch (caught) {
			error = caught;
		}
		expect(error).toBeInstanceOf(AppError);
		expect(error).toHaveProperty('code', 'forbidden');
	});
});

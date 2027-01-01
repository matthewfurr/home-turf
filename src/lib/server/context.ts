import type { Db } from './db/index';

export type Actor =
	| { type: 'user'; id: string; name: string; role: 'owner' | 'member' }
	| { type: 'api_key'; id: string; name: string }
	| { type: 'system' };

export type Ctx = { db: Db; actor: Actor; now: Date };

export type ErrorCode =
	| 'invalid'
	| 'not_found'
	| 'forbidden'
	| 'conflict'
	| 'unauthorized'
	| 'unavailable'
	| 'rate_limited';

export class AppError extends Error {
	constructor(
		public code: ErrorCode,
		message: string,
		public fields?: Record<string, string>
	) {
		super(message);
		this.name = 'AppError';
	}
}

export function requireOwner(ctx: Ctx): void {
	if (ctx.actor.type !== 'user' || ctx.actor.role !== 'owner') {
		throw new AppError('forbidden', 'Only the owner can do this.');
	}
}

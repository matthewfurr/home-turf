import { diffDays, type PlainDate } from '../dates';

export const LAWN_PATTERNS = ['stripes', 'diagonal', 'checkerboard', 'diamonds'] as const;
export type LawnPattern = (typeof LAWN_PATTERNS)[number];

const BLOCK_DAYS = LAWN_PATTERNS.length;

/** A small seeded generator of numbers in [0, 1): the same seed gives the same sequence. */
function mulberry32(seed: number): () => number {
	let state = seed;
	return () => {
		state = (state + 0x6d2b79f5) | 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
	};
}

function shuffledBlock(block: number): LawnPattern[] {
	const random = mulberry32(block);
	const order = [...LAWN_PATTERNS];
	for (let i = order.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[order[i], order[j]] = [order[j], order[i]];
	}
	return order;
}

/** Four days of mowing, each pattern once, never opening with the pattern the last block ended on. */
function patternsForBlock(block: number): LawnPattern[] {
	const order = shuffledBlock(block);
	// The swap below only touches the first two entries, so the previous block's last is its raw one.
	if (order[0] === shuffledBlock(block - 1)[BLOCK_DAYS - 1]) {
		[order[0], order[1]] = [order[1], order[0]];
	}
	return order;
}

/** The mowing pattern for a day. It changes daily on its own; there is deliberately no setting. */
export function patternForDate(date: PlainDate): LawnPattern {
	const day = diffDays('1970-01-01', date);
	const block = Math.floor(day / BLOCK_DAYS);
	return patternsForBlock(block)[day - block * BLOCK_DAYS];
}

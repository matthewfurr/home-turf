/** What the routes add to the services: the season they take, and the run they answer with. */
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { modules } from '#lib/server/engine/modules.ts';
import { addItem, addStep, createProgram } from '#lib/server/services/programs.ts';
import type { RunView } from '#lib/server/services/runs.ts';
import { saveYard } from '#lib/server/services/yard.ts';
import { setupTestDb } from '#lib/server/testing/db.ts';
import { testModule } from '#lib/server/testing/engine-module.ts';

let t: Awaited<ReturnType<typeof setupTestDb>>;
let programId: string;
let itemId: string;

beforeAll(async () => {
	t = await setupTestDb();
	vi.stubEnv('DATABASE_URL', t.url);
	vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-03-15T16:00:00Z') });
	// The routes use the app's own registry, which is empty but for what a test puts in it.
	modules.test = testModule().registry.test;
	await saveYard(t.ctx(), {
		name: 'Home',
		placeName: 'Columbia, South Carolina',
		latitude: 34.0,
		longitude: -81.03,
		timeZone: 'America/New_York',
		hardinessZone: '8b',
		lastSpringFrost: '03-20',
		firstFallFrost: '11-10'
	});
	programId = (await createProgram(t.ctx(), { module: 'test', name: 'Lawn' })).id;
	const step = await addStep(t.ctx(), programId, {
		title: 'Feed',
		trigger: { kind: 'date', on: '04-01', windowDays: 7 }
	});
	const payload = { label: 'Fertilizer', subjects: ['front'] };
	itemId = (await addItem(t.ctx(), step.id, { payload })).id;
});
afterAll(async () => {
	delete modules.test;
	vi.useRealTimers();
	await (await import('#lib/server/db/index.ts')).closeDb();
	vi.unstubAllEnvs();
	await t?.drop();
});

type Handler = (event: never) => Response | Promise<Response>;
type Answer = { data: RunView; error: { code: string; fields?: Record<string, string> } };

/** Calls a route's handler as a key would reach it. */
async function call(handler: Handler, params: Record<string, string>, body?: unknown) {
	const request = new Request('http://localhost/', {
		method: 'POST',
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const actor = { type: 'api_key', id: 'key', name: 'Key' };
	const res = await handler({ locals: { actor }, params, request } as never);
	return { status: res.status, ...((await res.json()) as Answer) };
}

async function readSeason(season: string, id = programId) {
	const { GET } = await import('./programs/[id]/runs/[season]/+server');
	return call(GET, { id, season });
}

async function lines() {
	const { data } = await readSeason('2027');
	return data.occurrences.flatMap((occurrence) =>
		occurrence.lines.map((line) => ({ ...line, occurrenceId: occurrence.id }))
	);
}

describe('the season of a run', () => {
	test.each(['20x7', '27', '20270', '1899', '2201', '2027.0', ' 2027'])(
		'%j is refused',
		async (season) => {
			const res = await readSeason(season);
			expect(res.status).toBe(422);
			expect(res.error.fields).toEqual({ season: 'Use a year from 1900 to 2200.' });
		}
	);

	test('is a year, and one with no run is not found', async () => {
		expect(await readSeason('2027')).toMatchObject({ status: 200, data: { season: 2027 } });
		expect((await readSeason('1900')).status).toBe(404);
		expect((await readSeason('2200')).status).toBe(404);
		expect((await readSeason('2027', 'a\0b')).status).toBe(404);
	});
});

describe('an action on a line', () => {
	test('answers with the run as it now stands', async () => {
		const [line] = await lines();
		const byLine = { id: line.id };
		const byItem = { id: line.occurrenceId, itemId };
		const state = (res: Answer) => res.data.occurrences[0].lines[0].state;

		const done = await import('./lines/[id]/done/+server');
		const first = await call(done.POST, byLine);
		expect(first).toMatchObject({ status: 200, data: { programId, season: 2027 } });
		expect(state(first)).toBe('done');

		const correct = await import('./lines/[id]/+server');
		const corrected = await call(correct.PATCH, byLine, { on: '2027-03-14' });
		expect(corrected.data.occurrences[0].lines[0].doneOn).toBe('2027-03-14');

		const back = await import('./lines/[id]/put-back/+server');
		expect(state(await call(back.POST, byLine))).toBe('todo');

		const skip = await import('./lines/[id]/skip/+server');
		expect(state(await call(skip.POST, byLine))).toBe('skipped');

		const itemBack = await import('./occurrences/[id]/items/[itemId]/put-back/+server');
		expect(state(await call(itemBack.POST, byItem))).toBe('todo');

		const itemSkip = await import('./occurrences/[id]/items/[itemId]/skip/+server');
		expect(state(await call(itemSkip.POST, byItem))).toBe('skipped');
		await call(itemBack.POST, byItem);

		const itemDone = await import('./occurrences/[id]/items/[itemId]/done/+server');
		const last = await call(itemDone.POST, byItem, { on: '2027-03-15' });
		expect(last.status).toBe(200);
		expect(state(last)).toBe('done');
	});

	test('is not found for a line or an occurrence there is not', async () => {
		const done = await import('./lines/[id]/done/+server');
		const itemDone = await import('./occurrences/[id]/items/[itemId]/done/+server');
		for (const id of ['nope', 'a\0b']) {
			expect((await call(done.POST, { id })).status).toBe(404);
			expect((await call(itemDone.POST, { id, itemId })).status).toBe(404);
		}
	});
});

describe('a choice', () => {
	test('answers with the run of this year, as it now stands', async () => {
		const keep = await import('./programs/[id]/choices/+server');
		const takeBack = await import('./programs/[id]/choices/take-back/+server');
		const choice = { itemId, ruleKey: 'feed', subject: 'front' };
		for (const { POST } of [keep, takeBack]) {
			const res = await call(POST, { id: programId }, choice);
			expect(res).toMatchObject({ status: 200, data: { programId, season: 2027 } });
		}
		const missing = await call(keep.POST, { id: programId }, { ...choice, itemId: 'nope' });
		expect(missing.status).toBe(404);
		expect((await call(keep.POST, { id: programId }, { itemId })).status).toBe(422);
	});
});

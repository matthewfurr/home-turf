/** What the program and rainfall routes add to the services: what they take and how they answer. */
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { modules } from '#lib/server/engine/modules.ts';
import {
	addItem,
	addStep,
	createProgram,
	getProgram,
	type Item,
	type Step
} from '#lib/server/services/programs.ts';
import { storeRain } from '#lib/server/services/rain.ts';
import type { RunView } from '#lib/server/services/runs.ts';
import { saveYard } from '#lib/server/services/yard.ts';
import { setupTestDb } from '#lib/server/testing/db.ts';
import type { RainDay } from '#lib/server/soil/open-meteo.ts';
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
type Answer<T = RunView> = { data: T; error: { code: string; fields?: Record<string, string> } };

/** Calls a route's handler as a key would reach it. */
async function call<T = RunView>(
	handler: Handler,
	params: Record<string, string>,
	body?: unknown,
	query = ''
) {
	const url = new URL(`http://localhost/${query}`);
	const request = new Request(url, {
		method: 'POST',
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const actor = { type: 'api_key', id: 'key', name: 'Key' };
	const res = await handler({ locals: { actor }, params, request, url } as never);
	return { status: res.status, ...((await res.json()) as Answer<T>) };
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

	test('is not found for an item that is not in the occurrence', async () => {
		const [{ occurrenceId }] = await lines();
		const other = await createProgram(t.ctx(), { module: 'test', name: 'Other' });
		const step = await addStep(t.ctx(), other.id, {
			trigger: { kind: 'date', on: '04-01', windowDays: 7 }
		});
		const payload = { label: 'Lime', subjects: ['front'] };
		const elsewhere = await addItem(t.ctx(), step.id, { payload });
		const before = await lines();

		const done = await import('./occurrences/[id]/items/[itemId]/done/+server');
		const skip = await import('./occurrences/[id]/items/[itemId]/skip/+server');
		const back = await import('./occurrences/[id]/items/[itemId]/put-back/+server');
		for (const { POST } of [done, skip, back]) {
			for (const id of [elsewhere.id, 'nope']) {
				const res = await call(POST, { id: occurrenceId, itemId: id });
				expect(res).toMatchObject({ status: 404, error: { code: 'not_found' } });
			}
		}
		expect(await lines()).toEqual(before);
	});
});

describe("a program's steps and items", () => {
	test('are added, changed and deleted', async () => {
		const { id } = await createProgram(t.ctx(), { module: 'test', name: 'Beds' });
		const steps = await import('./programs/[id]/steps/+server');
		const step = await import('./program-steps/[id]/+server');
		const items = await import('./program-steps/[id]/items/+server');
		const item = await import('./program-items/[id]/+server');

		const trigger = { kind: 'date', on: '05-01', windowDays: 7 };
		const addedStep = await call<Step>(steps.POST, { id }, { title: 'Mulch', trigger });
		expect(addedStep).toMatchObject({
			status: 201,
			data: { programId: id, position: 1, title: 'Mulch', trigger, items: [] }
		});
		const byStep = { id: addedStep.data.id };
		expect(await call<Step>(step.PATCH, byStep, { title: 'Mulch again' })).toMatchObject({
			status: 200,
			data: { id: byStep.id, title: 'Mulch again', trigger }
		});

		const payload = { label: 'Bark', subjects: ['bed'] };
		const addedItem = await call<Item>(items.POST, byStep, { payload });
		expect(addedItem).toMatchObject({
			status: 201,
			data: { stepId: byStep.id, position: 1, payload }
		});
		const byItem = { id: addedItem.data.id };
		const changed = { ...payload, label: 'Straw' };
		expect(await call<Item>(item.PATCH, byItem, { payload: changed })).toMatchObject({
			status: 200,
			data: { id: byItem.id, payload: changed }
		});

		expect(await call<null>(item.DELETE, byItem)).toEqual({ status: 200, data: null });
		expect((await getProgram(t.ctx(), id)).steps).toMatchObject([{ id: byStep.id, items: [] }]);
		expect(await call<null>(step.DELETE, byStep)).toEqual({ status: 200, data: null });
		expect((await getProgram(t.ctx(), id)).steps).toEqual([]);
	});
});

describe('rainfall', () => {
	test('is listed for a range of days, a page at a time', async () => {
		const days = [
			{ date: '2027-03-10', totalMm: 1 },
			{ date: '2027-03-11', totalMm: 2.5 },
			{ date: '2027-03-12', totalMm: 0 }
		];
		await storeRain(t.ctx(), days);
		const { GET } = await import('./rain-readings/+server');
		const list = (query: string) => call<RainDay[]>(GET, {}, undefined, query);

		expect(await list('?from=2027-03-10&to=2027-03-11')).toEqual({
			status: 200,
			data: days.slice(0, 2)
		});
		expect(await list('?from=2027-03-01&to=2027-03-31&limit=1&offset=2')).toEqual({
			status: 200,
			data: days.slice(2)
		});
		const refused = await list('?from=2027-03-10');
		expect(refused.status).toBe(422);
		expect(Object.keys(refused.error.fields ?? {})).toEqual(['to']);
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

	test('answers with nothing when the program has no run this year', async () => {
		const { id } = await createProgram(t.ctx(), { module: 'test', name: 'No run' });
		const step = await addStep(t.ctx(), id, {
			trigger: { kind: 'date', on: '04-01', windowDays: 7 }
		});
		const payload = { label: 'Fertilizer', subjects: ['front'] };
		const item = await addItem(t.ctx(), step.id, { payload });

		const keep = await import('./programs/[id]/choices/+server');
		const takeBack = await import('./programs/[id]/choices/take-back/+server');
		const choice = { itemId: item.id, ruleKey: 'feed', subject: 'front' };
		const now = new Date();
		// Adding to it made the runs of 2027 and 2028. Those of a later year wait for the daily job.
		vi.setSystemTime(new Date('2029-03-15T16:00:00Z'));
		try {
			for (const { POST } of [keep, takeBack]) {
				expect(await call(POST, { id }, choice)).toEqual({ status: 200, data: null });
			}
		} finally {
			vi.setSystemTime(now);
		}
	});
});

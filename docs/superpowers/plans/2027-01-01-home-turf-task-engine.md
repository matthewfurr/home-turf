# Home Turf Task Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend the foundation's task engine so a module can run a yearly program of steps with items, set off by dates, events, readings or earlier steps, with rules checked before anything goes down.

**Architecture:** Two pure libraries under `src/lib/engine/` (milestone detection, and a layout function that turns a program plus what has happened into dated occurrences with findings) and thin Postgres services around them that bring stored occurrences, lines and tasks in line with the result. Modules plug in through a code registry; the foundation ships none and proves the engine with a test-only module. Part A (readings and milestones) is working software on its own; Part B (programs) builds on it.

**Tech Stack:** SvelteKit 3, Svelte 5, TypeScript, Drizzle + postgres.js, pg-boss, Zod 4, Vitest, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2027-01-01-home-turf-task-engine-design.md`. Read it before starting any task. Section numbers below (§) refer to it. The product design is `docs/superpowers/specs/2026-12-31-home-turf-design.md`.

## Global Constraints

- Business logic lives only in `src/lib/server/services/` and the pure code in `src/lib/engine/`. A page or API route that contains a rule is a defect.
- Every service function takes `ctx: Ctx` first and reads time from `ctx.now`, never `new Date()`. "Today" is `yardToday(ctx)`.
- Dates are `PlainDate` strings (`'YYYY-MM-DD'`) in the yard's time zone. A day of the year is `'MM-DD'`.
- Stored units are fixed: temperature in °C, rainfall in mm. Only `src/lib/units.ts` converts or formats. Screens show °F and inches.
- American spelling everywhere: code, copy, API addresses (`/programs`, not `/programmes`).
- `/api/v1` only gains fields and addresses. Every new route is described in `src/lib/server/api/openapi.ts`, and `openapi.test.ts` must pass.
- Every foundation test passes untouched. A foundation test that needs editing to pass is a finding to report, except where this plan names the edit.
- A task made for a step has origin `rule` and a source link.
- Nothing is forbidden by a rule: every finding can be kept. "Not known" is an answer.
- The foundation ships no module. Tests use `src/lib/server/testing/engine-module.ts`.
- Schema changes go in `src/lib/server/db/schema.ts`, then `pnpm db:generate` writes the migration under `drizzle/`. Commit both.
- No new dependency. If one seems needed, stop and ask.
- Import direction, to keep services free of cycles: `yard-read` and `task-rows` and `occurrence-read` import only the schema and helpers; `soil`, `rain` → `yard-read`; `measures` → `soil`, `rain`; `runs` → those; `lines` → `runs`; `tasks` → `lines`; `events` → `tasks`, `runs`; `milestones` → `events`, `measures`; `programs` → `milestones`, `runs`; `choices` → `runs`. Never the other way: `runs` reads the `event` table itself and never imports `events`, `milestones` or `tasks`.
- Interface quality bar, as the foundation's: WCAG AA contrast, keyboard use with visible focus, 44px tap targets on phones, no text under 12px, color never the only signal.
- Commands: `pnpm exec vitest run --project unit <file>`, `pnpm exec vitest run --project integration <file>` (needs `devenv up -d postgres`), `pnpm check`, `pnpm lint`, `pnpm test:e2e`.
- Commit after every task with the message given. Do not push, open a pull request or create GitHub issues unless the owner says so.

## Review Focus

1. **A trigger names a series that has no event this season** (a milestone that could not be made, a frost event missing). Expected: that step and the steps counting from it are returned as undated, nothing throws, the rest of the run is laid out. Test in Task 8.
2. **Readings with holes**: a missing day, null hours, a service that is down for a week. Expected: "three days running" means three consecutive calendar days, a gap breaks the run, and a stale series leaves expected dates alone. Tests in Tasks 2, 5 and 6.
3. **Two actions at once on one step**: a line marked done on the module's page while the task is marked done in This Week. Expected: one wins, the other gets a `conflict`, the module is told once per line. Test in Task 12.
4. **A module's hook throws** while a line is being marked. Expected: the whole change rolls back, the line is still to do, the caller gets the error. Test in Task 12.
5. **Stored data the module no longer accepts**: an item whose payload fails the module's schema, or a line on an archived area. Expected: the layout continues; the item is reported with a finding, the archived area's lines are dropped, nothing throws. Test in Task 11.

## File Structure

```
src/lib/engine/                    pure, no database
  types.ts                         Trigger, Rule, Finding, LayoutInput, LayoutResult, ItemFacts
  triggers.ts                      Zod schemas for triggers; seriesOf()
  milestones.ts                    crossing(), expectedOn()
  layout.ts                        layOut(): dates for every occurrence
  checks.ts                        runChecks(), checkEntry(): rules along the timeline
src/lib/server/engine/
  modules.ts                       EngineModule, ModuleRegistry, modules
  measures.ts                      soil_temp and rain as daily series
src/lib/server/soil/
  open-meteo.ts                    fetchWeather(), fetchSoilHistory()      (modified)
  agromonitoring.ts                createPolygon(), fetchAgroSoil()
src/lib/server/services/
  yard-read.ts                     getYard(), yardToday()                  (moved from yard.ts)
  task-rows.ts                     closeTaskRow(), reopenTaskRow()         (moved from tasks.ts)
  soil.ts  rain.ts  agromonitoring.ts
  milestones.ts                    ensureMilestone(), refreshMilestones()
  programs.ts                      programs, steps, items
  runs.ts                          ensureRuns(), layOutRun(), readRun()
  occurrence-read.ts               occurrenceOfTask(), attachOccurrences()
  lines.ts                         markLines(), correctLine(), task sync
  choices.ts                       keep(), takeBack(), askAbout()
src/lib/server/testing/engine-module.ts
src/lib/schemas/  rain.ts  programs.ts  lines.ts
src/routes/api/v1/  rain-readings/  programs/…  program-steps/…  program-items/…  occurrences/…  lines/…
```

---

# Part A: Readings and milestones

### Task 1: Tables for readings, milestones and the Agromonitoring key

**Files:**
- Modify: `src/lib/server/db/schema.ts`, `src/lib/server/services/events.ts` (the conflict target in `ensureYardEvents`), `src/lib/tasks/anchor.ts`
- Create: `drizzle/0010_*.sql` (generated)
- Test: `src/lib/server/services/events.int.test.ts` (add), `src/lib/tasks/anchor.test.ts` (add)

**Interfaces:**
- Produces, in `schema.ts`:
  - `soilReading.source` enum becomes `['open-meteo', 'agromonitoring']`.
  - `rainReading`: `date` (date, string mode), `source` (`['open-meteo']`), `totalMm` (double), `fetchedAt`; primary key `(date, source)`.
  - `agroSample`: `at` (timestamptz, primary key), `t10C` (double).
  - `agromonitoring`: `id` (integer, primary key, check `id = 1`), `apiKey` (text, not null), `polygonId` (text, null), `updatedAt`.
  - `event`: `kind` enum gains `'milestone'`; new columns `series` (text, not null, default `''`), `watch` (jsonb, null, typed `{ measure: string; direction: 'rises' | 'falls'; value: number }`), `actualBy` (text enum `['engine', 'hand']`, null), `expectedBy` (text enum `['forecast', 'history', 'fallback']`, null: what a milestone's expected date rests on). The unique `event_kind_year` is replaced by `event_series_year` on `(kind, series, year)`.
- Produces, in `anchor.ts`: `isMilestone(e: Pick<YardEvent, 'kind'>): boolean`; `isFixed(e)`: true for frost dates and milestones. `isFrostDate` now returns true only for the two frost kinds.
- `EventKind` in `events.ts` gains `'milestone'`; `YardEvent` gains `series: string`, `watch: … | null`, `actualBy: 'engine' | 'hand' | null`, `expectedBy: 'forecast' | 'history' | 'fallback' | null`.

- [ ] **Step 1: Write the failing tests**

```ts
// events.int.test.ts
it('keeps two milestones in one year apart by their series, and refuses the same one twice', async () => {
	const row = (series: string) => ({ id: randomUUID(), kind: 'milestone' as const, title: 'm', subjectType: 'yard' as const,
		series, year: 2027, expectedStart: '2027-02-24', expectedEnd: '2027-02-24' });
	await t.db.insert(event).values(row('milestone:soil_temp:rises:12.8'));
	await t.db.insert(event).values(row('milestone:soil_temp:falls:21.1'));
	await expect(t.db.insert(event).values(row('milestone:soil_temp:rises:12.8'))).rejects.toThrow();
});
it('still makes one frost event of each kind a year', async () => {
	await ensureYardEvents(t.ctx(), 2027); await ensureYardEvents(t.ctx(), 2027);
	expect(await t.db.$count(event, eq(event.year, 2027))).toBe(2);
});
// anchor.test.ts
expect(isFrostDate({ kind: 'milestone' })).toBe(false);
expect(isFixed({ kind: 'milestone' })).toBe(true);
expect(isFixed({ kind: 'custom' })).toBe(false);
```

- [ ] **Step 2: Run them.** `pnpm exec vitest run --project integration src/lib/server/services/events.int.test.ts` fails: `series` is not a column.
- [ ] **Step 3: Change `schema.ts` as listed, run `pnpm db:generate`, and read the generated SQL:** it must add columns and tables, drop `event_kind_year`, add `event_series_year`, and touch nothing else.
- [ ] **Step 4: In `ensureYardEvents`, change the conflict target to `[event.kind, event.series, event.year]`.** In `events.ts`, replace each `isFrostDate(current)` guard with `isFixed(current)` and give milestones their own messages: changing title, subject or expected dates is refused with "A milestone comes from the readings. Only confirm it here."; deleting with "A milestone cannot be deleted." In `updateEvent`, when a milestone's actual dates change, set `actualBy` to `'hand'`, or `null` when they are cleared. Update the other `isFrostDate` call sites (`area-looks.ts`, `EventDetail.svelte`, `MonthGrid.svelte`, `calendar/+page.server.ts`) to `isFixed` where the meaning is "cannot be edited", leaving the snowflake icon on `isFrostDate`.
- [ ] **Step 5: Run** `pnpm exec vitest run --project integration` and `pnpm exec vitest run --project unit` and `pnpm check`. All pass, the foundation's included.
- [ ] **Step 6: Commit**: `feat: tables for rainfall, milestones and a second soil source`

### Task 2: Open-Meteo: the forecast, rainfall and past years

**Files:**
- Modify: `src/lib/server/soil/open-meteo.ts`, `src/lib/server/soil/open-meteo.test.ts`, `src/lib/server/testing/soil.ts`, `e2e/geocoding-stub.ts`, `playwright.config.ts`

**Interfaces:**
- Produces:
  - `type SoilDay = { date: PlainDate; meanC: number; minC: number; maxC: number }` (unchanged), `type RainDay = { date: PlainDate; totalMm: number }`.
  - `fetchWeather(q: { latitude: number; longitude: number; timeZone: string; today: PlainDate; pastDays: 7 | 92 }, fetchFn?: typeof fetch): Promise<{ soil: SoilDay[]; soilForecast: SoilDay[]; rain: RainDay[] }>`. One request to the forecast address with `hourly=soil_temperature_6cm`, `daily=precipitation_sum`, `past_days`, `forecast_days=16`. `soil` and `rain` hold days before `today`; `soilForecast` holds `today` and after.
  - `fetchSoilHistory(q: { latitude: number; longitude: number; timeZone: string; from: PlainDate; to: PlainDate }, fetchFn?): Promise<SoilDay[]>`, from `process.env.HOME_TURF_HISTORY_URL ?? 'https://historical-forecast-api.open-meteo.com/v1/forecast'` with `start_date`, `end_date`, `hourly=soil_temperature_6cm`.
  - Both throw `AppError('unavailable', …)` as `fetchSoilDays` does today. `fetchSoilDays` is removed.
  - `testing/soil.ts`: `weatherStub(opts?: { soilC?: number; rainMm?: number })` and `weatherDown()` replace `soilStub` and `soilDown`. The stub answers 8 past days (2027-03-07 to 14), today (2027-03-15) and 15 forecast days.

- [ ] **Step 1: Write the failing tests** in `open-meteo.test.ts`, keeping the existing cases under their new function name:

```ts
it('asks for 16 days ahead and the daily rain, in one request', async () => {
	const fetchFn = weatherStub();
	await fetchWeather({ ...place, today: '2027-03-15', pastDays: 7 }, fetchFn);
	const url = new URL(String(fetchFn.mock.calls[0][0]));
	expect(url.searchParams.get('forecast_days')).toBe('16');
	expect(url.searchParams.get('daily')).toBe('precipitation_sum');
	expect(url.searchParams.get('past_days')).toBe('7');
});
it('splits soil days into those read and those forecast, at today', async () => {
	const w = await fetchWeather({ ...place, today: '2027-03-15', pastDays: 7 }, weatherStub());
	expect(w.soil.at(-1)!.date).toBe('2027-03-14');
	expect(w.soilForecast[0].date).toBe('2027-03-15');
	expect(w.soilForecast).toHaveLength(16);
});
it('gives rain only for days that are over, and leaves out a day with no figure', async () => { /* null in precipitation_sum */ });
it('asks the archive for a span of days', async () => {
	const fetchFn = weatherStub();
	await fetchSoilHistory({ ...place, from: '2022-01-01', to: '2022-12-31' }, fetchFn);
	const url = new URL(String(fetchFn.mock.calls[0][0]));
	expect(url.host).toBe('historical-forecast-api.open-meteo.com');
	expect(url.searchParams.get('start_date')).toBe('2022-01-01');
});
```

- [ ] **Step 2: Run** `pnpm exec vitest run --project unit src/lib/server/soil/open-meteo.test.ts`: fails, `fetchWeather` is not exported.
- [ ] **Step 3: Implement both functions.** Share the hourly-to-daily grouping between them. Keep the ten-second timeout and the logging.
- [ ] **Step 4: Make the end-to-end stub answer the new request:** in `e2e/geocoding-stub.ts` add `daily: { time, precipitation_sum }` with 0 for every day, hourly values through 15 days ahead, and answer `/v1/history` the same way; in `playwright.config.ts` add `HOME_TURF_HISTORY_URL: 'http://127.0.0.1:4174/v1/history'`.
- [ ] **Step 5: Keep the callers working:** in `soil.ts`, `refreshSoil` calls `fetchWeather({ …, pastDays: 7 })` and stores its `.soil`, and the tests that used `soilStub` and `soilDown` use `weatherStub` and `weatherDown`. Task 3 replaces `refreshSoil`.
- [ ] **Step 6: Run** unit, integration and `pnpm check`: pass.
- [ ] **Step 7: Commit**: `feat: fetch the soil forecast, rainfall and past years from Open-Meteo`

### Task 3: Storing rainfall and past soil temperature

**Files:**
- Create: `src/lib/server/services/yard-read.ts`, `src/lib/server/services/rain.ts`, `src/lib/schemas/rain.ts`, `src/routes/api/v1/rain-readings/+server.ts`, `src/lib/server/services/rain.int.test.ts`
- Modify: `src/lib/server/services/yard.ts`, `src/lib/server/services/soil.ts`, `src/lib/server/jobs/index.ts`, `src/lib/units.ts`, `src/lib/server/api/openapi.ts`, and their tests

**Interfaces:**
- Consumes: `fetchWeather`, `fetchSoilHistory` (Task 2).
- Produces:
  - `yard-read.ts`: `getYard(ctx)`, `yardToday(ctx, loaded?)`, moved unchanged out of `yard.ts`, which re-exports them. `soil.ts` and `rain.ts` import from `yard-read`.
  - `soil.ts`: `refreshWeather(ctx, fetchFn?): Promise<{ soilForecast: SoilDay[] } | null>` replaces `refreshSoil`. It stores soil and rain, asks for 92 past days when `rain_reading` is empty and 7 otherwise, and returns the forecast without storing it. `null` without a yard. `backfillSoilHistory(ctx, fetchFn?): Promise<number>` fetches the five full calendar years before this one, one request a year, only when no stored reading is older than 400 days.
  - `rain.ts`: `storeRain(ctx, days: RainDay[]): Promise<void>` (upsert), `listRain(ctx, range: { from; to; limit?; offset? }): Promise<RainDay[]>`, `rainOver(ctx, days: number): Promise<number | null>` (the sum of the last `days` days before today, or `null` if any of those days has no reading).
  - `schemas/rain.ts`: `rainRange`, `rainListQuery`, shaped like `schemas/soil.ts`.
  - `units.ts`: `mmToInches(mm: number): number`, `formatRain(mm: number, system?: UnitSystem): string` giving `'0.2 in'` (one decimal), `fahrenheitToCelsius(f: number): number`.
  - `GET /api/v1/rain-readings?from&to` → `{ data: [{ date, totalMm }] }`.
  - `saveYard`, when the yard moved, also deletes `rainReading` and `agroSample`.
  - `runDaily` calls `refreshWeather` then `backfillSoilHistory`, each inside the existing "service is away" catch.

- [ ] **Step 1: Write the failing tests**

```ts
// rain.int.test.ts
it('stores a day once, and the later figure wins', async () => {
	await storeRain(t.ctx(), [{ date: '2027-03-10', totalMm: 4 }]);
	await storeRain(t.ctx(), [{ date: '2027-03-10', totalMm: 6 }]);
	expect(await listRain(t.ctx(), { from: '2027-03-01', to: '2027-03-31' })).toEqual([{ date: '2027-03-10', totalMm: 6 }]);
});
it('sums the days before today, and says nothing when a day is missing', async () => {
	// ctx.now is 2027-03-15; store 2027-03-12, 13, 14 with 1, 2, 3 mm
	expect(await rainOver(t.ctx(), 3)).toBe(6);
	expect(await rainOver(t.ctx(), 4)).toBeNull();
});
// soil.int.test.ts
it('asks for 92 days the first time and 7 after that', async () => { /* inspect past_days on two calls */ });
it('fetches five past years once', async () => {
	const fetchFn = weatherStub();
	expect(await backfillSoilHistory(t.ctx(), fetchFn)).toBeGreaterThan(0);
	expect(fetchFn).toHaveBeenCalledTimes(5);
	await backfillSoilHistory(t.ctx(), fetchFn);
	expect(fetchFn).toHaveBeenCalledTimes(5);
});
// yard.int.test.ts
it('drops rainfall along with soil readings when the yard moves', async () => { /* … */ });
// units.test.ts
expect(formatRain(5.08)).toBe('0.2 in');
expect(fahrenheitToCelsius(55)).toBeCloseTo(12.78, 2);
// openapi.test.ts: '/api/v1/rain-readings' is described with a get
```

- [ ] **Step 2: Run** the integration and unit projects: the new cases fail.
- [ ] **Step 3: Implement.** Move the two yard readers first and run the whole suite before anything else, so a broken import shows on its own.
- [ ] **Step 4: Run** `pnpm exec vitest run --project integration`, `--project unit`, `pnpm check`, `pnpm lint`. All pass. Update `jobs.int.test.ts` and `soil.int.test.ts` only for the renamed function and stub.
- [ ] **Step 5: Commit**: `feat: store rainfall and five past years of soil temperature`

### Task 4: Agromonitoring as the soil source when a key is set

**Files:**
- Create: `src/lib/server/soil/agromonitoring.ts` (+ `.test.ts`), `src/lib/server/services/agromonitoring.ts` (+ `.int.test.ts`)
- Modify: `src/lib/server/services/soil.ts`, `src/lib/server/jobs/index.ts`, `src/lib/schemas/soil.ts`, `src/lib/server/api/openapi.ts`, `src/routes/(app)/+layout.server.ts`, `src/lib/components/shell/TopBar.svelte`, `src/routes/(app)/settings/yard/+page.server.ts`, `src/routes/(app)/settings/yard/+page.svelte`, `e2e/yard-settings.spec.ts`

**Interfaces:**
- Produces:
  - `soil/agromonitoring.ts`: `createPolygon(key: string, at: { latitude: number; longitude: number }, fetchFn?): Promise<string>` posts a square of 110 m sides centered on the point (1.21 ha, over the service's 1 ha floor) to `https://api.agromonitoring.com/agro/1.0/polygons?appid=…` and returns its id. `fetchAgroSoil(key: string, polygonId: string, fetchFn?): Promise<{ at: Date; t10C: number }>` reads `…/soil?polyid=…&appid=…` and converts `t10` from kelvin. A 401 throws `AppError('unauthorized', 'Agromonitoring did not accept the key.')`; anything else that fails throws `unavailable`. The base address comes from `process.env.HOME_TURF_AGRO_URL` when set.
  - `services/agromonitoring.ts`: `agroStatus(ctx): Promise<{ hasKey: boolean }>`; `saveAgroKey(ctx, key: string | null): Promise<void>` (`requireOwner`; trims; `null` or `''` removes the row and every `agromonitoring` soil reading and sample); `sampleAgroSoil(ctx, fetchFn?): Promise<boolean>` (no key → `false`; makes the polygon if there is none; stores a sample; rewrites that local day's `soil_reading` row with `depthCm: 10`, `source: 'agromonitoring'`, and the mean, lowest and highest of the day's samples).
  - `soil.ts`: `type SoilReading = SoilDay & { source: 'open-meteo' | 'agromonitoring' }`. `listSoil` and `latestSoil` return one row a day: the Agromonitoring row when that day has one, else Open-Meteo's. The fixed-depth filter goes; each source has one depth.
  - `saveYard`, when the yard moved, clears `agromonitoring.polygonId`.
  - `startJobs` adds a queue `soil-sample`, scheduled `'15 5,17 * * *'` UTC, whose worker calls `sampleAgroSoil`. `runDaily` also calls it once.
  - The key is never sent to a page or the API. Pages get `hasKey` only.
  - `GET /api/v1/soil-readings` rows gain `source`.

- [ ] **Step 1: Write the failing tests**

```ts
// soil/agromonitoring.test.ts
it('turns kelvin into Celsius', async () => {
	const fetchFn = vi.fn(() => Promise.resolve(Response.json({ dt: 1805112000, t10: 285.95, moisture: 0.2, t0: 284 })));
	expect((await fetchAgroSoil('k', 'p', fetchFn)).t10C).toBeCloseTo(12.8, 1);
});
it('registers a square of more than one hectare around the yard', async () => { /* parse the posted GeoJSON: 5 points, first equals last, sides about 110 m */ });
it('says the key was refused on a 401', async () => { await expect(...).rejects.toMatchObject({ code: 'unauthorized' }); });
// services/agromonitoring.int.test.ts
it('only the owner sets the key', async () => { await expect(saveAgroKey(t.ctx(member), 'k')).rejects.toMatchObject({ code: 'forbidden' }); });
it('makes the day’s figure the mean of its samples', async () => { /* two samples 12 and 14 on one day → meanC 13, minC 12, maxC 14 */ });
it('prefers Agromonitoring on a day that has both, and falls back on a day that has one', async () => {
	// open-meteo 2027-03-13: 10, 2027-03-14: 11; agromonitoring 2027-03-14: 13
	expect(await listSoil(t.ctx(), { from: '2027-03-13', to: '2027-03-14' })).toMatchObject([
		{ date: '2027-03-13', meanC: 10, source: 'open-meteo' }, { date: '2027-03-14', meanC: 13, source: 'agromonitoring' } ]);
});
it('leaves the readings as they are when the key stops working', async () => { /* fetch answers 401: sampleAgroSoil rejects, listSoil still answers from open-meteo */ });
it('forgets the polygon when the yard moves, and makes a new one at the next sample', async () => { /* … */ });
it('removing the key removes its readings', async () => { /* … */ });
```

- [ ] **Step 2: Run** them: fail, the modules do not exist.
- [ ] **Step 3: Implement the fetcher, the service and the preferred-source reads.**
- [ ] **Step 4: Settings → Yard profile:** under the yard form, for the owner only, a field labeled "Agromonitoring key" with the help text "Optional. With a key, soil temperature comes from Agromonitoring. Without one it comes from Open-Meteo." and a Save button posting to a new `agro` action. When a key is set the field is empty with the note "A key is set." and a "Remove the key" button (destructive). A member does not see the section. The top bar names the source of the figure it shows: the existing Open-Meteo link for an Open-Meteo reading, the plain text "Agromonitoring" for the other.
- [ ] **Step 5: Add to `e2e/yard-settings.spec.ts`:** the owner saves a key (the stub server answers the polygon and soil requests at `HOME_TURF_AGRO_URL`), sees "A key is set.", and the key's text is nowhere in the page source; a member sees no such field.
- [ ] **Step 6: Run** unit, integration, `pnpm check`, `pnpm lint`, `pnpm test:e2e`. All pass.
- [ ] **Step 7: Commit**: `feat: Agromonitoring as the soil temperature source when a key is set`

### Task 5: Working out a milestone from readings

**Files:**
- Create: `src/lib/engine/milestones.ts`, `src/lib/engine/milestones.test.ts`

**Interfaces:**
- Produces:
  - `type DayValue = { date: PlainDate; value: number }`, `type Watch = { measure: string; direction: 'rises' | 'falls'; value: number }`.
  - `crossing(days: DayValue[], watch: Pick<Watch, 'direction' | 'value'>, year: number): PlainDate | null`: the first day, from January 1 for `rises` and July 1 for `falls`, that begins three consecutive calendar days at or above (or at or below) the value. `days` may be unsorted and may have gaps.
  - `expectedOn(a: { watch; year: number; today: PlainDate; readings: DayValue[]; forecast: DayValue[]; history: DayValue[]; fallback?: string }): { on: PlainDate; by: 'forecast' | 'history' | 'fallback' } | null`, by §6.2: the crossing in readings and forecast together; else the median of the crossings in each of the five years before `year` that had one, moved to `year`, and if that day is on or before the last forecast day, the day after it; else `fallback` (`'MM-DD'`) in `year` with the same rule; else `null`.

- [ ] **Step 1: Write the failing tests**

```ts
const warm = (from: string, n: number, value = 13) => Array.from({ length: n }, (_, i) => ({ date: addDays(from, i), value }));
it('does not count one warm day', () => {
	expect(crossing([...warm('2027-02-01', 1), ...warm('2027-02-02', 5, 10)], { direction: 'rises', value: 12.8 }, 2027)).toBeNull();
});
it('counts the first of three days running', () => {
	expect(crossing([...warm('2027-02-10', 2, 10), ...warm('2027-02-12', 3)], { direction: 'rises', value: 12.8 }, 2027)).toBe('2027-02-12');
});
it('needs the three days to follow one another', () => {
	const days = [{ date: '2027-02-12', value: 13 }, { date: '2027-02-13', value: 13 }, { date: '2027-02-15', value: 13 }];
	expect(crossing(days, { direction: 'rises', value: 12.8 }, 2027)).toBeNull();
});
it('does not read a cold spring as autumn', () => {
	expect(crossing(warm('2027-03-01', 10, 5), { direction: 'falls', value: 21.1 }, 2027)).toBeNull();
	expect(crossing(warm('2027-10-08', 3, 20), { direction: 'falls', value: 21.1 }, 2027)).toBe('2027-10-08');
});
it('takes the day the forecast shows', () => {
	expect(expectedOn({ watch, year: 2027, today: '2027-02-20', readings: warm('2027-02-15', 5, 10),
		forecast: [...warm('2027-02-20', 2, 10), ...warm('2027-02-22', 14)], history: [] })).toEqual({ on: '2027-02-22', by: 'forecast' });
});
it('takes the middle of the past years when the forecast does not reach it', () => {
	// crossings on 02-20, 02-24, 03-01 in 2024 to 2026; forecast ends 2027-02-05 with no crossing
	expect(expectedOn({ ...base, today: '2027-01-21' })).toEqual({ on: '2027-02-24', by: 'history' });
});
it('never expects a day the forecast has ruled out', () => {
	// same history; forecast runs to 2027-03-02 with no crossing
	expect(expectedOn({ ...base, today: '2027-02-15', forecast: cold('2027-02-15', 16) })?.on).toBe('2027-03-03');
});
it('uses the module’s date when there is no past data, and nothing when there is neither', () => {
	expect(expectedOn({ ...none, fallback: '03-01' })).toEqual({ on: '2027-03-01', by: 'fallback' });
	expect(expectedOn(none)).toBeNull();
});
```

- [ ] **Step 2: Run** `pnpm exec vitest run --project unit src/lib/engine/milestones.test.ts`: fails, no such module.
- [ ] **Step 3: Implement the two functions.**
- [ ] **Step 4: Run** it again: passes.
- [ ] **Step 5: Commit**: `feat: work out a milestone from daily readings`

### Task 6: Milestone events

**Files:**
- Create: `src/lib/server/engine/measures.ts`, `src/lib/server/services/milestones.ts`, `src/lib/server/services/milestones.int.test.ts`, `e2e/milestone.spec.ts`
- Modify: `src/lib/engine/triggers.ts` (create, with `seriesOf` only for now), `src/lib/server/jobs/index.ts`, `src/lib/server/services/yard.ts`, `src/lib/units.ts`, `src/lib/components/EventDetail.svelte`, `src/lib/components/MonthGrid.svelte`, `src/lib/server/api/openapi.ts`

**Interfaces:**
- Consumes: `crossing`, `expectedOn` (Task 5); `listSoil`, `listRain`, `refreshWeather` (Tasks 3, 4).
- Produces:
  - `triggers.ts`: `seriesOf(w: Watch): string` → `'milestone:soil_temp:rises:12.8'` (value rounded to one decimal).
  - `measures.ts`: `type Measure = { id: string; daily(ctx, from: PlainDate, to: PlainDate): Promise<DayValue[]>; title(w: Watch): string }`; `type MeasureRegistry = Record<string, Measure>`; `measures` holds `soil_temp` (the day's mean from `listSoil`; title "Soil warms to 55°F" or "Soil cools to 70°F") and `rain` (from `listRain`; title "Rain reaches 0.5 in" or "Rain falls to 0.5 in").
  - `milestones.ts`:
    - `ensureMilestone(ctx, w: Watch, year: number, fallback?: string, registry?: MeasureRegistry): Promise<YardEvent>`. Makes the one-day yard event of kind `milestone` if it is not there, with its expected date and `expectedBy` from `expectedOn` using the stored readings and no forecast. With no date to give, throws `AppError('invalid', 'Home Turf has no past readings for this yet. Give a usual date.', { fallback: … })`.
    - `refreshMilestones(ctx, soilForecast: SoilDay[], registry?): Promise<number>`: for every milestone of this year and next whose `actualBy` is not `'hand'`: set the actual date and `actualBy: 'engine'` when `crossing` finds one in the stored readings; otherwise move the expected date, and `expectedBy`, to what `expectedOn` gives. Skip the expected date when the measure's newest reading is more than 3 days before today. Calls `afterEventDatesChanged` for each event it changed and returns how many.
    - `resetMilestones(ctx): Promise<void>`: clears engine-confirmed actual dates. `saveYard` calls it when the yard moved.
  - `runDaily` calls `refreshMilestones` after the weather, with `[]` for the forecast when the weather was unavailable.
  - `units.ts`: `formatThreshold(measure: 'soil_temp' | 'rain', value: number): string`.

- [ ] **Step 1: Write the failing tests** in `milestones.int.test.ts`:

```ts
const watch = { measure: 'soil_temp', direction: 'rises', value: 12.8 } as const;
it('makes one event a year, titled in Fahrenheit', async () => {
	const a = await ensureMilestone(t.ctx(), watch, 2027, '03-01');
	const b = await ensureMilestone(t.ctx(), watch, 2027, '03-01');
	expect(b.id).toBe(a.id);
	expect(a).toMatchObject({ kind: 'milestone', title: 'Soil warms to 55°F', series: 'milestone:soil_temp:rises:12.8',
		expectedStart: '2027-03-01', expectedEnd: '2027-03-01', expectedBy: 'fallback', actualStart: null });
});
it('asks for a usual date when it has nothing to go on', async () => {
	await expect(ensureMilestone(t.ctx(), watch, 2027)).rejects.toMatchObject({ code: 'invalid' });
});
it('confirms it from three days of readings, and moves a task that follows it', async () => {
	// ctx.now 2027-03-15; readings 12 to 14 March at 13°C; a task anchored to the milestone's start, offset 0
	expect(await refreshMilestones(t.ctx(), [])).toBe(1);
	expect(await getEvent(t.ctx(), id)).toMatchObject({ actualStart: '2027-03-12', actualBy: 'engine' });
	expect((await getTask(t.ctx(), taskId)).dueStart).toBe('2027-03-12');
});
it('leaves alone a milestone someone confirmed by hand, and takes it back when they undo that', async () => {
	await confirmEvent(t.ctx(), id, { edge: 'both', date: '2027-03-05' });
	await refreshMilestones(t.ctx(), []);
	expect((await getEvent(t.ctx(), id)).actualStart).toBe('2027-03-05');
	await unconfirmEvent(t.ctx(), id, { edge: 'both' });
	await refreshMilestones(t.ctx(), []);
	expect((await getEvent(t.ctx(), id)).actualBy).toBe('engine');
});
it('keeps the expected date when the readings have stopped', async () => { /* newest reading 2027-03-05, now 2027-03-15: expectedStart unchanged */ });
it('changes nothing the second time', async () => { expect(await refreshMilestones(t.ctx(), [])).toBe(0); });
it('forgets what it confirmed when the yard moves', async () => { /* saveYard with a new place → actualStart null */ });
it('refuses to retitle or delete one', async () => { /* updateEvent title → invalid; deleteEvent → invalid */ });
```

- [ ] **Step 2: Run** them: fail, no such module.
- [ ] **Step 3: Implement** `seriesOf`, the measures and the service.
- [ ] **Step 4: Calendar:** a milestone shows a thermometer icon (`@lucide/svelte/icons/thermometer`) where a frost date shows a snowflake. Its detail says "Expected from the readings and the forecast." until it happens and "Read from the soil temperature." once the engine confirms it, keeps the buttons to confirm it by hand, and has no Edit or Delete. The events API gains `series`, `watch` and `actualBy` in its description.
- [ ] **Step 5: Write `e2e/milestone.spec.ts`:** insert a milestone row for this year (`soil_temp` rises to 10°C) with SQL as `e2e/soil.spec.ts` inserts readings; move the yard in Settings so the daily job runs against the stub (14.5°C every day); open Calendar on the month of the first stubbed day and expect "Soil warms to 50°F" shown as happened on that day. Restore the yard afterwards.
- [ ] **Step 6: Run** unit, integration, `pnpm check`, `pnpm lint`, `pnpm test:e2e`. All pass.
- [ ] **Step 7: Commit**: `feat: milestones, confirmed from the readings`

---

# Part B: Programs

### Task 7: The engine's types, trigger schemas, module registry and test module

**Files:**
- Create: `src/lib/engine/types.ts`, `src/lib/engine/triggers.test.ts`, `src/lib/server/engine/modules.ts`, `src/lib/server/testing/engine-module.ts`
- Modify: `src/lib/engine/triggers.ts` (made in Task 6 with `seriesOf`)

**Interfaces:**
- Produces, in `types.ts` (everything later tasks share):

```ts
export type Trigger =
	| { kind: 'date'; on: string; windowDays: number }                                  // on: 'MM-DD'
	| { kind: 'event'; series: string; edge: 'start' | 'end'; offsetDays: number; beforeDays: number; afterDays: number }
	| { kind: 'milestone'; measure: string; direction: 'rises' | 'falls'; value: number; beforeDays: number; afterDays: number; fallback?: string }
	| { kind: 'after'; stepId: string; itemId?: string; minDays: number; maxDays: number }
	| { kind: 'whenever'; measure: string; lookbackDays: number; aggregate: 'sum' | 'mean'; below?: number; above?: number; windowDays: number; restDays: number };

export type ItemFacts = { label: string; subjects: string[]; tags: string[]; contributions: { measure: string; subject: string; amount: number }[] };

type RuleBase = { key: string; reason: string; sourceUrl: string };
export type Rule =
	| (RuleBase & { kind: 'limit'; measure: string; subject: string; max: number; min?: number })
	| (RuleBase & { kind: 'window'; tag: string; subject: string; from: string; to: string })        // 'MM-DD'; may wrap the year's end
	| (RuleBase & { kind: 'gap'; tag: string; afterTag: string; subject: string; minDays: number })
	| (RuleBase & { kind: 'together'; tagA: string; tagB: string; sameDay?: 'yes' | 'no'; sameMix?: 'yes' | 'no'; note?: string });

export type Finding = {
	ruleKey: string; kind: Rule['kind'] | 'module'; effect: 'left_out' | 'warning' | 'note';
	itemId: string; subject: string; otherItemId?: string;
	reason: string; sourceUrl: string; figures: Record<string, number | string>; kept: boolean;
};
export type Entry = { on: PlainDate; subject: string; tags: string[]; contributions: { measure: string; amount: number }[] };
export type Choice = { itemId: string; ruleKey: string; subject: string };

export type LineIn = { itemId: string; subject: string; state: 'todo' | 'done' | 'skipped'; doneOn: PlainDate | null };
export type OccurrenceIn = {
	stepId: string; number: number; state: 'open' | 'done' | 'skipped'; closedOn: PlainDate | null;
	expectedOn: PlainDate; dueStart: PlainDate; dueEnd: PlainDate; baselineExpectedOn: PlainDate; pinned: boolean; lines: LineIn[];
};
export type StepIn = { id: string; trigger: Trigger; items: { id: string; facts: ItemFacts }[] };
export type LayoutInput = {
	season: number; today: PlainDate; steps: StepIn[];
	events: Record<string, { expected: PlainDate; actual: PlainDate | null; expectedBy: 'forecast' | 'history' | 'fallback' | null }>;   // by series, for this season
	occurrences: OccurrenceIn[]; conditions: Record<string, boolean>;               // by step id, for 'whenever'
	rules: Rule[]; choices: Choice[]; entries: Entry[];                            // entries: outside any program, and other runs
	pairs: [string, string][]; moduleFindings: Finding[];
};
export type Basis = {
	trigger: Trigger['kind']; byHand: boolean; overdue: boolean; movedDays: number;
	from?: { series?: string; stepId?: string; itemId?: string; date: PlainDate; happened: boolean; expectedBy?: 'forecast' | 'history' | 'fallback' };
};
export type LineOut = { itemId: string; subject: string; on: PlainDate; leftOut: boolean; findings: Finding[] };
export type OccurrenceOut = { stepId: string; number: number; expectedOn: PlainDate; dueStart: PlainDate; dueEnd: PlainDate; basis: Basis; remove: boolean; lines: LineOut[] };
export type Total = { ruleKey: string; subject: string; applied: number; planned: number; max: number; min?: number };
export type LayoutResult = { occurrences: OccurrenceOut[]; undated: { stepId: string; reason: 'no_event' | 'follows_undated' }[]; totals: Total[] };
```

- Produces, in `triggers.ts`: `trigger: z.ZodType<Trigger>` (a discriminated union; days are whole numbers from 0 to 366, `windowDays` and `maxDays` at least 1, `maxDays >= minDays`, exactly one of `below` and `above`, `on` and `fallback` a real `'MM-DD'`); `seriesFor(t: Trigger): string | null` (the series of an `event` or `milestone` trigger).
- Produces, in `modules.ts`:

```ts
export type StepRef = { id: string; programId: string; position: number; title: string };
export type LineChange = { kind: 'done' | 'skipped' | 'reopened' | 'corrected'; lineId: string; itemId: string; subject: string; payload: unknown; on: PlainDate | null; details: Record<string, unknown> };
export type EngineModule = {
	id: string;
	payload: z.ZodType;
	describe(ctx: Ctx, payload: unknown, programId: string): Promise<ItemFacts>;
	rules(ctx: Ctx, run: { programId: string; season: number }): Promise<Rule[]>;
	findings?(ctx: Ctx, run: { programId: string; season: number }, lines: LineOut[]): Promise<Finding[]>;
	outside?(ctx: Ctx, subjects: string[], from: PlainDate, to: PlainDate): Promise<Entry[]>;
	pairs?(a: ItemFacts, b: ItemFacts): boolean;
	stepTitle(step: StepRef): string;
	stepSource(ctx: Ctx, step: StepRef): Promise<string>;
	occurrenceHref(o: { programId: string; season: number; occurrenceId: string }): string;
	onLine(ctx: Ctx, change: LineChange): Promise<void>;
};
export type ModuleRegistry = Record<string, EngineModule>;
export const modules: ModuleRegistry = {};        // none yet: Lawn adds the first
```

- Produces, in `testing/engine-module.ts`: `testModule(opts?: { rules?: Rule[]; pairs?: boolean; failOn?: LineChange['kind'] }): { registry: ModuleRegistry; changes: LineChange[] }`. Its id is `'test'`; its payload is `z.strictObject({ label: text(), subjects: z.array(text()).min(1), tags: z.array(text()).default([]), adds: z.array(z.strictObject({ measure: text(), amount: z.number() })).default([]) })`; `describe` gives each `adds` entry to every subject; `stepTitle` is `` `Test: ${step.title}` ``; `stepSource` is `'https://example.com/source'`; `occurrenceHref` is `` `/test/${o.occurrenceId}` ``; `onLine` pushes to `changes`, or throws when `failOn` matches.

- [ ] **Step 1: Write the failing tests** in `triggers.test.ts`: each kind parses from a plain object; `{ kind: 'date', on: '02-30', windowDays: 14 }` is refused; `after` with `maxDays < minDays` is refused; `whenever` with both `below` and `above`, or neither, is refused; an unknown kind is refused; `seriesFor({ kind: 'milestone', measure: 'soil_temp', direction: 'rises', value: 12.78, … })` is `'milestone:soil_temp:rises:12.8'`; `seriesFor` of an `after` trigger is `null`.
- [ ] **Step 2: Run** `pnpm exec vitest run --project unit src/lib/engine/triggers.test.ts`: fails.
- [ ] **Step 3: Write the three new files and extend `triggers.ts`.**
- [ ] **Step 4: Run** the unit project and `pnpm check`: pass.
- [ ] **Step 5: Commit**: `feat: the engine's types, trigger schemas and module registry`

### Task 8: Laying a run out: the dates

**Files:**
- Create: `src/lib/engine/layout.ts`, `src/lib/engine/layout.test.ts`

**Interfaces:**
- Consumes: the types of Task 7; `addDays`, `diffDays`, `monthDayInYear` from `src/lib/dates.ts`.
- Produces: `layOut(input: LayoutInput): LayoutResult`. In this task `lines[].findings` is `[]`, `leftOut` is `false` and `totals` is `[]`; Task 9 fills them.

The rules, from §5.2 and §5.3:

- **Date:** expected `monthDayInYear(on, season)`; due from it for `windowDays`.
- **Event and milestone:** from `events[series]`: the actual date if there is one, else the expected one, plus `offsetDays` (0 for a milestone). Due from `beforeDays` ahead to `afterDays` past.
- **After:** the reference day of the earlier step, in this order: the named item's last `doneOn`, if every line of that item is done; the occurrence's `closedOn`, if it is done; the expected day it had, if it is skipped; else the later of its expected day and today. Expected is that day plus `minDays`; due to that day plus `maxDays`.
- **Whenever:** an open occurrence stays as it is while its condition holds, and comes back with `remove: true` once the condition stops, unless one of its lines is done. With none open and the condition holding, and no earlier one closed fewer than `restDays` days before today, a new one numbered one past the highest, expected today, due for `windowDays`.
- A done or skipped occurrence comes back exactly as stored. An open one with `pinned` keeps its window, and its expected day is the window's first day.
- `on` for each line: its `doneOn` if done; else the occurrence's expected day, or today if that is later and the occurrence is open. Skipped lines are not returned.
- A step whose series has no event is listed in `undated` as `no_event`; a step counting from an undated step as `follows_undated`. Neither gets an occurrence.
- `basis.movedDays` is the days from `baselineExpectedOn` to the new expected day (0 for a new occurrence); `overdue` says the expected day has passed and the step is open; `from` names what the day was counted from.

- [ ] **Step 1: Write the failing tests.** Build inputs with two helpers, `step(id, trigger, items?)` and `input(overrides)`. The chain used throughout:

```ts
const soil = 'milestone:soil_temp:rises:12.8';
const chain = [
	step('s1', { kind: 'milestone', measure: 'soil_temp', direction: 'rises', value: 12.8, beforeDays: 14, afterDays: 14 }),
	step('s2', { kind: 'after', stepId: 's1', minDays: 28, maxDays: 42 }),
	step('s3', { kind: 'after', stepId: 's2', minDays: 28, maxDays: 42 })
];
const base = input({ season: 2027, today: '2027-01-10', steps: chain, events: { [soil]: { expected: '2027-02-24', actual: null, expectedBy: 'history' } } });

it('dates a chain from a milestone, and says what the date rests on', () => {
	expect(layOut(base).occurrences[0].basis.from).toEqual({ series: soil, date: '2027-02-24', happened: false, expectedBy: 'history' });
	expect(dates(layOut(base))).toEqual([
		['s1', '2027-02-24', '2027-02-10', '2027-03-10'],
		['s2', '2027-03-24', '2027-03-24', '2027-04-07'],
		['s3', '2027-04-21', '2027-04-21', '2027-05-05'] ]);        // [step, expectedOn, dueStart, dueEnd]
});
it('moves the later steps when one goes down late, and says by how much', () => {
	const r = layOut(after(base, { s1: done('2027-03-03') }));
	expect(dates(r)[1]).toEqual(['s2', '2027-03-31', '2027-03-31', '2027-04-14']);
	expect(r.occurrences[1].basis).toMatchObject({ movedDays: 7, from: { stepId: 's1', date: '2027-03-03', happened: true } });
});
it('counts an overdue step from today, so the ones after it slide', () => {
	const r = layOut({ ...after(base, { s1: done('2027-03-03') }), today: '2027-04-10' });
	expect(r.occurrences[1].basis.overdue).toBe(true);
	expect(r.occurrences[1].lines[0].on).toBe('2027-04-10');
	expect(dates(r)[2]).toEqual(['s3', '2027-05-08', '2027-05-08', '2027-05-22']);
});
it('leaves a step moved by hand where it was put, and counts from there', () => {
	const r = layOut(after(base, { s1: done('2027-03-03'), s2: pinned('2027-04-20', '2027-04-25') }));
	expect(dates(r)[1]).toEqual(['s2', '2027-04-20', '2027-04-20', '2027-04-25']);
	expect(dates(r)[2][1]).toBe('2027-05-18');
});
it('does not move the rest when a step is skipped', () => {
	const r = layOut({ ...after(base, { s1: done('2027-03-03'), s2: skipped('2027-03-31') }), today: '2027-06-01' });
	expect(dates(r)[2][1]).toBe('2027-04-28');
});
it('counts from a named item once that item is done, though the step is still open', () => { /* s3 after s2's item 'fert', done 2027-04-02 → 2027-04-30 */ });
it('counts from the whole step when the named item is never done', () => { /* item skipped, step done 2027-04-05 → 2027-05-03 */ });
it('puts a dated step on its day, and 29 February on the 28th outside a leap year', () => {
	expect(dates(layOut(input({ steps: [step('d', { kind: 'date', on: '02-29', windowDays: 14 })] })))[0])
		.toEqual(['d', '2027-02-28', '2027-02-28', '2027-03-13']);
});
it('follows what happened over what was expected for an event', () => { /* frost expected 03-20, actual 03-25, offset 7, before 0, after 6 → 04-01, 04-01, 04-07 */ });
it('raises a whenever step when its condition holds, takes it away when it stops, and rests', () => {
	const w = [step('w', { kind: 'whenever', measure: 'rain', lookbackDays: 21, aggregate: 'sum', below: 2.5, windowDays: 7, restDays: 7 })];
	const first = layOut(input({ today: '2027-06-10', steps: w, conditions: { w: true } }));
	expect(dates(first)).toEqual([['w', '2027-06-10', '2027-06-10', '2027-06-16']]);
	expect(layOut(feed(first, { conditions: { w: false } })).occurrences[0].remove).toBe(true);
	expect(layOut(feed(first, { conditions: { w: true }, close: { w: done('2027-06-11') }, today: '2027-06-14' })).occurrences).toHaveLength(1);
	expect(layOut(feed(first, { conditions: { w: true }, close: { w: done('2027-06-11') }, today: '2027-06-18' })).occurrences).toHaveLength(2);
});
it('reports a step with no event, and those that follow it, and lays out the rest', () => {
	const r = layOut({ ...base, events: {}, steps: [...chain, step('d', { kind: 'date', on: '03-01', windowDays: 14 })] });
	expect(r.undated).toEqual([{ stepId: 's1', reason: 'no_event' }, { stepId: 's2', reason: 'follows_undated' }, { stepId: 's3', reason: 'follows_undated' }]);
	expect(r.occurrences.map((o) => o.stepId)).toEqual(['d']);
});
it('gives the same answer when fed its own answer', () => { expect(layOut(feed(layOut(base)))).toEqual(layOut(base)); });
```

`after`, `feed`, `done`, `skipped`, `pinned` and `dates` are small test helpers that turn a result back into `occurrences` input; write them at the top of the test file.

- [ ] **Step 2: Run** `pnpm exec vitest run --project unit src/lib/engine/layout.test.ts`: fails.
- [ ] **Step 3: Implement `layOut`.**
- [ ] **Step 4: Run** it: passes.
- [ ] **Step 5: Commit**: `feat: lay a run out into dated occurrences`

### Task 9: Laying a run out: the checks

**Files:**
- Create: `src/lib/engine/checks.ts`, `src/lib/engine/checks.test.ts`
- Modify: `src/lib/engine/layout.ts` (call the checks), `src/lib/engine/layout.test.ts` (two cases)

**Interfaces:**
- Produces:
  - `runChecks(a: { lines: (LineOut & { state: 'todo' | 'done'; facts: ItemFacts; order: number })[]; entries: Entry[]; rules: Rule[]; choices: Choice[]; pairs: [string, string][]; moduleFindings: Finding[]; season: number }): { lines: LineOut[]; totals: Total[] }`.
  - `checkEntry(a: { entry: Entry; entries: Entry[]; rules: Rule[] }): Finding[]`: the limit, window and gap findings one more entry would meet, with `itemId: ''`.
  - `layOut` now returns findings, `leftOut` and `totals`.

The rules, from §7:

- Lines and entries are walked in date order; on one day, entries and done lines come before lines to do, then in step and item order.
- **Limit:** a running sum per rule, subject and calendar year of the line's day. A line to do that would take it past `max` gets a `left_out` finding with `figures: { wouldReach, max }`. Compare with a tolerance of `1e-9`.
- **Window:** a line to do with the tag whose day is outside `from`..`to` in its own year gets `left_out` with `figures: { on, from, to }` as full dates. A window whose `from` is after its `to` wraps the year's end.
- **Gap:** a line to do with `tag`, fewer than `minDays` after the latest earlier line or entry with `afterTag` on the subject, gets `left_out` with `figures: { lastOn, allowedFrom }`.
- A line already done is never left out, and always counts. An entry always counts. A left-out line counts for nothing.
- A choice matching the line's item, the rule's key and the subject sets `kept: true` on that finding, and the finding then has no effect.
- **Together:** for each pair in `pairs`, on each subject both items have a line to do in the same occurrence: take the rules whose tags match the two items, either way round, in the order given; for `sameDay` and for `sameMix` the first rule that states it decides. One finding on the later item, with `otherItemId`, `figures: { sameDay, sameMix }` where an unstated answer is `'unknown'`, and effect `warning` if either answer is `'no'`, else `note`. With no matching rule at all: a `note` with both `'unknown'`, `ruleKey: 'together:unknown'`, and an empty reason and source.
- `moduleFindings` are merged onto their lines as given; one with effect `left_out` and not kept leaves the line out.
- `totals`: for each limit rule, for `season`: `applied` (done lines and entries) and `planned` (those plus lines to do that are not left out).

- [ ] **Step 1: Write the failing tests** in `checks.test.ts`:

```ts
const limit = { kind: 'limit', key: 'n:back', measure: 'n', subject: 'back', max: 4, min: 2, reason: 'r', sourceUrl: 'https://example.com' } as const;
it('leaves out the line that would pass a limit, and lets a smaller later one in', () => {
	const r = runChecks(lines([['a', '2027-05-01', 1.5], ['b', '2027-06-01', 1.5], ['c', '2027-07-01', 1.5], ['d', '2027-08-01', 1.0]], [limit]));
	expect(r.lines.map((l) => l.leftOut)).toEqual([false, false, true, false]);
	expect(r.lines[2].findings[0]).toMatchObject({ ruleKey: 'n:back', effect: 'left_out', figures: { wouldReach: 4.5, max: 4 }, kept: false });
	expect(r.totals).toEqual([{ ruleKey: 'n:back', subject: 'back', applied: 0, planned: 4, max: 4, min: 2 }]);
});
it('keeps a line the household chose to keep', () => { /* choice for c → leftOut false, kept true, d then left out */ });
it('counts a done line and never leaves it out', () => { /* … */ });
it('counts an entry from outside the program', () => { /* entry of 3.0 on 2027-04-01 → second 1.5 line left out */ });
it('counts a line that slid into January in the new year', () => {
	const r = runChecks(lines([['a', '2027-06-01', 3.5], ['b', '2028-01-05', 1.0]], [limit]));
	expect(r.lines[1].leftOut).toBe(false);
});
it('leaves a line out on one area and not the other', () => { /* one item, subjects front and back, limit on front only */ });
it('leaves out a tagged line outside its window, with the window’s dates', () => {
	const w = { kind: 'window', key: 'feed:back', tag: 'nitrogen', subject: 'back', from: '05-01', to: '08-15', reason: 'r', sourceUrl: 'https://example.com' } as const;
	const r = runChecks(lines([['a', '2027-08-20', 0, ['nitrogen']]], [w]));
	expect(r.lines[0].findings[0].figures).toEqual({ on: '2027-08-20', from: '2027-05-01', to: '2027-08-15' });
});
it('reads a window that wraps the year’s end', () => { /* from '11-01' to '02-15': 2027-01-10 in, 2027-03-01 out */ });
it('leaves out a line too soon after the last, and says when it would be allowed', () => {
	// gap of 28 days after tag p:x; entry on 2027-06-01, line on 2027-06-20
	expect(r.lines[0].findings[0].figures).toEqual({ lastOn: '2027-06-01', allowedFrom: '2027-06-29' });
});
it('answers each of same day and same mix from the first rule that states it', () => {
	// rules in order: { tagA: 'p:a', tagB: 'p:b', sameDay: 'yes' }, { tagA: 't:liquid', tagB: 't:liquid', sameMix: 'no' }
	expect(finding).toMatchObject({ kind: 'together', effect: 'warning', otherItemId: 'a', figures: { sameDay: 'yes', sameMix: 'no' } });
});
it('says not known when no rule speaks', () => { expect(finding).toMatchObject({ effect: 'note', figures: { sameDay: 'unknown', sameMix: 'unknown' } }); });
it('tells what one more entry would meet', () => { expect(checkEntry({ entry, entries, rules: [limit] })[0].figures).toEqual({ wouldReach: 4.5, max: 4 }); });
```

And two in `layout.test.ts`: an overdue feeding whose window closed on August 15 is left out when today is September 1; a line left out of a step whose other lines go ahead does not stop the step being dated.

- [ ] **Step 2: Run** `pnpm exec vitest run --project unit src/lib/engine`: the new cases fail.
- [ ] **Step 3: Implement `checks.ts` and call it at the end of `layOut`.**
- [ ] **Step 4: Run** the unit project: passes, Task 8's cases included.
- [ ] **Step 5: Commit**: `feat: check rules along a run's timeline`

### Task 10: Programs, steps and items

**Files:**
- Modify: `src/lib/server/db/schema.ts`; create `drizzle/0011_*.sql` (generated)
- Create: `src/lib/schemas/programs.ts`, `src/lib/server/services/programs.ts`, `src/lib/server/services/programs.int.test.ts`

**Interfaces:**
- Produces, in `schema.ts` (ids are `text` UUIDs as elsewhere):
  - `program`: `id`, `module`, `name`, `subjectType` (`['yard', 'area']`), `subjectId` (→ `area.id`, null), `createdAt`, `archivedAt`.
  - `programStep`: `id`, `programId` →, `position` (integer), `title`, `trigger` (jsonb, `Trigger`), `notes`, `removedAt`.
  - `programItem`: `id`, `stepId` →, `position`, `payload` (jsonb), `removedAt`.
  - `programRun`: `id`, `programId` →, `season` (integer); unique `(programId, season)`.
  - `occurrence`: `id`, `runId` →, `stepId` →, `number` (integer, default 1), `expectedOn`, `dueStart`, `dueEnd`, `baselineExpectedOn`, `baselineStart`, `baselineEnd` (dates), `basis` (jsonb, `Basis`), `state` (`['open', 'done', 'skipped']`), `closedOn`, `taskId` (→ `task.id`, null, unique, `onDelete: 'set null'`); unique `(runId, stepId, number)`.
  - `occurrenceLine`: `id`, `occurrenceId` → (`onDelete: 'cascade'`), `itemId` →, `subject` (text), `position`, `payload` (jsonb), `state` (`['todo', 'done', 'skipped']`), `doneOn`, `details` (jsonb, default `{}`), `findings` (jsonb, `Finding[]`, default `[]`), `leftOut` (boolean, default false); unique `(occurrenceId, itemId, subject)`.
  - `findingChoice`: `id`, `itemId` →, `ruleKey`, `subject`, `actorType`, `actorId`, `actorName`, `decidedAt`; unique `(itemId, ruleKey, subject)`.
- Produces, in `schemas/programs.ts`: `stepInput` (`title` optional, `trigger`, `notes` optional, `position` optional), `stepPatch`, `itemInput` (`payload`: any JSON object, `position` optional), `itemPatch`, `programListQuery` (`module` optional).
- Produces, in `programs.ts`:
  - `type Item = { id; stepId; position; payload: unknown }`, `type Step = { id; programId; position; title; trigger: Trigger; notes; items: Item[] }`, `type Program = { id; module; name; subjectType; subjectId; steps: Step[] }`. Removed steps and items are left out.
  - `createProgram(ctx, input: { module: string; name: string; subjectType?: 'yard' | 'area'; subjectId?: string | null }, registry?): Promise<Program>`; `listPrograms(ctx, f?: { module?: string })`; `getProgram(ctx, id)`.
  - `addStep(ctx, programId, input, registry?): Promise<Step>`, `updateStep(ctx, stepId, patch, registry?)`, `deleteStep(ctx, stepId)`, `addItem(ctx, stepId, input, registry?): Promise<Item>`, `updateItem(ctx, itemId, patch, registry?)`, `deleteItem(ctx, itemId)`. A `position` in an input or patch puts the step or item there and renumbers the rest from 1.
  - Refusals, all `AppError`: an unknown module (`not_found`); a payload the module's schema refuses (`invalid`, with the schema's field messages); an `after` trigger naming a step that is not earlier in the same program, or an item that is not in that step (`invalid`, "Choose an earlier round."); moving or deleting a step another step counts from (`conflict`, "“<title>” counts from this one. Change that first."). A step with no title gets `` `Step ${position}` ``.
  - `deleteStep` and `deleteItem` set `removedAt`. Task 11 clears them out of runs where nothing was done.
  - Each change ends by calling `afterProgramChanged(ctx, programId)`, exported from this file as a function that does nothing yet; Task 11 fills it.

- [ ] **Step 1: Write the failing tests** in `programs.int.test.ts`, with `testModule()`:

```ts
it('adds steps in order and gives an untitled one a name', async () => {
	const p = await createProgram(t.ctx(), { module: 'test', name: 'Lawn' }, registry);
	await addStep(t.ctx(), p.id, { trigger: date('03-01') }, registry);
	await addStep(t.ctx(), p.id, { title: 'Second', trigger: date('04-01') }, registry);
	expect((await getProgram(t.ctx(), p.id)).steps.map((s) => [s.position, s.title])).toEqual([[1, 'Step 1'], [2, 'Second']]);
});
it('puts a step where it is told and renumbers the rest', async () => { /* position: 1 on a third step */ });
it('checks an item against its module', async () => {
	await expect(addItem(t.ctx(), stepId, { payload: { label: 'x' } }, registry)).rejects.toMatchObject({ code: 'invalid' });
});
it('lets a step count only from an earlier one of the same program', async () => { /* later step, other program's step, unknown id → invalid */ });
it('refuses to delete or move a step another counts from', async () => { await expect(deleteStep(t.ctx(), first)).rejects.toMatchObject({ code: 'conflict' }); });
it('leaves a deleted step and item out of the program', async () => { /* … */ });
it('refuses a module it does not know', async () => { /* createProgram module 'nope' → not_found */ });
```

- [ ] **Step 2: Run** them: fail.
- [ ] **Step 3: Add the tables, run `pnpm db:generate`, read the SQL, then write the schemas and the service.**
- [ ] **Step 4: Run** the integration project and `pnpm check`: pass.
- [ ] **Step 5: Commit**: `feat: programs, steps and items`

### Task 11: Runs: bringing stored occurrences and tasks in line

**Files:**
- Create: `src/lib/server/services/task-rows.ts`, `src/lib/server/services/occurrence-read.ts`, `src/lib/server/services/runs.ts`, `src/lib/server/services/runs.int.test.ts`
- Modify: `src/lib/server/services/tasks.ts` (use `task-rows`; `Task.occurrence`), `src/lib/server/services/week.ts`, `src/lib/server/services/programs.ts` (`afterProgramChanged`), `src/lib/server/services/events.ts` (`afterEventDatesChanged`), `src/lib/server/jobs/index.ts`

**Interfaces:**
- Consumes: `layOut` (Tasks 8, 9), `programs.ts` (Task 10), `ensureMilestone`, measures and `rainOver` (Tasks 3, 6).
- Produces:
  - `task-rows.ts`: `closeTaskRow(ctx, row, action: 'done' | 'skipped', occurredOn: PlainDate, details?)` and `reopenTaskRow(ctx, row, window?)`: the status change and its log entry, lifted out of `closeTask` and `reopenTask` with no change in behavior. `tasks.ts` calls them.
  - `occurrence-read.ts`: `type TaskOccurrence = { id: string; programId: string; season: number; stepId: string; linesDone: number; linesTotal: number; href: string }` (left-out lines are in neither count); `occurrenceOfTask(ctx, taskId): Promise<{ id; runId; programId; season } | null>`; `attachOccurrences(ctx, tasks: Task[], registry?): Promise<Task[]>`.
  - `Task` gains `occurrence: TaskOccurrence | null`. `getTask`, `listTasks` and `weekView` return it filled in.
  - `runs.ts`:
    - `ensureRuns(ctx, year: number): Promise<void>`: a run row for every program that is not archived, for that year.
    - `layOutRun(ctx, runId: string, opts?: { rebase?: boolean; cascade?: boolean }, registry?, measureRegistry?): Promise<void>`: gathers the input, calls `layOut`, and writes the result in one transaction with the run's row locked. `rebase` resets the baselines of open occurrences. `cascade` (default true) then lays out, once each, the runs that share a subject and come after this one in order of program `createdAt`, then season.
    - `layOutProgram(ctx, programId, opts?)`, `layOutAll(ctx)`, `layOutRunsFollowing(ctx, eventId)`.
    - `readRun(ctx, programId: string, season: number, registry?): Promise<RunView>` where `RunView = { programId; season; occurrences: { id; stepId; title; number; state; closedOn; expectedOn; dueStart; dueEnd; baselineExpectedOn; baselineStart; baselineEnd; basis: Basis; taskId: string | null; inProgram: boolean; lines: { id; itemId; subject; label; payload; state; doneOn; details; leftOut; findings: Finding[] }[] }[]; undated: LayoutResult['undated']; totals: Total[] }`.
  - `programs.ts` gains `ensureSeason(ctx, year: number, registry?): Promise<void>`: for every program that is not archived, `ensureMilestone` for each milestone trigger with its `fallback`, then `ensureRuns`. A milestone that cannot be made is logged and left; its step comes back undated.
  - `afterProgramChanged` calls `ensureSeason` for this year and next and `layOutProgram` with `rebase: true`. `afterEventDatesChanged` also calls `layOutRunsFollowing`. `runDaily` ends with `ensureSeason` for both years and `layOutAll`.

What writing the result means (§5.3, §8.1):

- An occurrence is inserted with its baselines equal to its first dates, updated when its dates or basis change, and deleted with its task when it comes back with `remove`.
- Lines: one per item and subject in the result. A new one is inserted to do with the item's payload; one to do has its payload, findings and `leftOut` refreshed; one whose item or subject is gone is deleted if it is to do and kept if not. A subject that is an archived area is dropped before the layout.
- A step or item with `removedAt` is passed to `layOut` only for runs where one of its lines is done or skipped; elsewhere its occurrences and lines to do are deleted.
- An item whose payload the module's schema refuses is not described; its lines get one module finding, effect `warning`, `ruleKey: 'engine:payload'`, reason "This item no longer fits what the module expects. Edit it."
- The task: an open occurrence with at least one line to do that is not left out has one, made with `title: module.stepTitle(step)`, `origin: 'rule'`, `sourceUrl: await module.stepSource(ctx, step)`, the occurrence's window, and `areaId` set only when every line's subject is the same area. Its window follows the occurrence's unless the task is pinned. An open occurrence with no such line has its task deleted.
- `conditions` for a `whenever` step: `rainOver` or the mean of the soil series over `lookbackDays`, compared with `below` or `above`; a `null` reading counts as the condition not holding.
- `entries`: what `module.outside` returns for the run's subjects from January 1 of the season before to December 31 of the season after, plus the lines of other runs on those subjects in that span: a done line on its `doneOn`, a line to do that is not left out on its occurrence's expected day or today if later.

- [ ] **Step 1: Write the failing tests** in `runs.int.test.ts`, with `testModule()` and `ctx.now` at 2027-03-15:

```ts
it('makes one task for a step, from the module’s title and source', async () => {
	// program with one dated step (04-01, 14 days) holding one item on area A
	await layOutProgram(t.ctx(), p.id);
	const [task] = await listTasks(t.ctx(), {});
	expect(task).toMatchObject({ title: 'Test: Step 1', origin: 'rule', sourceUrl: 'https://example.com/source',
		dueStart: '2027-04-01', dueEnd: '2027-04-14', areaId: areaA, occurrence: { linesDone: 0, linesTotal: 1, href: expect.stringContaining('/test/') } });
});
it('leaves the area empty when a step covers two', async () => { /* … areaId null, linesTotal 2 */ });
it('changes nothing the second time', async () => { /* snapshot of occurrence, occurrence_line and task rows is equal after a second layOutProgram */ });
it('makes no task for a step whose lines are all left out, and makes one when a line is kept', async () => { /* window rule; then a findingChoice row inserted directly */ });
it('moves a task with its event, and not one moved by hand', async () => { /* updateEvent on a frost date; rescheduleTask on another */ });
it('raises a watering step in a dry spell and takes it away when it rains', async () => { /* whenever rain sum below 2.5 over 21 days; then storeRain 10 mm and layOutAll */ });
it('keeps what was done when its step is deleted, and drops the rest', async () => { /* one line set done by SQL; deleteStep → this year's occurrence stays with inProgram false, next year's is gone */ });
it('reports an item the module no longer accepts and goes on', async () => { /* payload rewritten by SQL → finding engine:payload, other steps dated */ });
it('drops the lines of an archived area', async () => { /* … */ });
it('lays out next year after this year, so a limit sees both', async () => { /* a December line sliding to January counts against next year's run */ });
it('reads a run with its lines, findings, totals and reasons', async () => { /* readRun shape */ });
```

And in `jobs.int.test.ts`: `runDaily` makes runs for this year and next for an existing program.

- [ ] **Step 2: Run** them: fail.
- [ ] **Step 3: Lift `closeTaskRow` and `reopenTaskRow` out of `tasks.ts`** and run the whole integration project: still green, no test edited.
- [ ] **Step 4: Implement `occurrence-read.ts`, `runs.ts` and `ensureSeason`, and wire the three callers.**
- [ ] **Step 5: Run** integration, unit, `pnpm check`: pass. Foundation tests that compare a whole `Task` need `occurrence: null` added to what they expect; that edit is allowed.
- [ ] **Step 6: Commit**: `feat: lay runs out into occurrences, lines and tasks`

### Task 12: Lines, and a step's task

**Files:**
- Create: `src/lib/schemas/lines.ts`, `src/lib/server/services/lines.ts`, `src/lib/server/services/lines.int.test.ts`
- Modify: `src/lib/server/services/tasks.ts`, `src/lib/server/services/tasks.int.test.ts` (add)

**Interfaces:**
- Consumes: `layOutRun`, `occurrenceOfTask`, `closeTaskRow`, `reopenTaskRow` (Task 11).
- Produces, in `schemas/lines.ts`: `lineDone` (`on` optional `plainDate`, `details` optional JSON object, as `completion` in `schemas/tasks.ts`), `lineCorrection` (`on` and `details`, at least one).
- Produces, in `lines.ts`:
  - `type LineTarget = { lineId: string } | { occurrenceId: string; itemId: string }`.
  - `markDone(ctx, target: LineTarget, input?: { on?: PlainDate; details?: Record<string, unknown> }, registry?): Promise<void>`; `markSkipped(ctx, target, registry?)`; `putBack(ctx, target, registry?)`; `correctLine(ctx, lineId: string, patch: { on?: PlainDate; details?: Record<string, unknown> }, registry?)`.
  - `closeFromTask(ctx, taskId: string, action: 'done' | 'skipped', on: PlainDate, registry?): Promise<boolean>` and `reopenFromTask(ctx, taskId, registry?): Promise<boolean>`: `false` when the task is not a step's.
  - Every one of them runs in one transaction that locks the occurrence, tells the module with `onLine` once for each line it changes, settles the occurrence and its task, and then calls `layOutRun`.

The rules (§8.1):

- Done and skipped touch only lines that are to do. Done skips lines that are left out. A day after today is refused as `completeTask` refuses it. A target with nothing to change is a `conflict`: "That is already done."
- `putBack` sets a line to to-do and keeps its `details`. `correctLine` works only on a done line, writes nothing to the log, and tells the module with `corrected`.
- **Settling:** when no line is to do (left-out lines aside), the occurrence is `done` with `closedOn` the latest `doneOn` if any line is done, and `skipped` with `closedOn` today otherwise; its task is closed the same way through `closeTaskRow`. When a closed occurrence gains a line to do, it is `open` again and its task is reopened through `reopenTaskRow`.
- In `tasks.ts`: `completeTask` and `skipTask` call `closeFromTask` first and, when it returns `true`, return the task as it now is; `reopenTask` likewise with `reopenFromTask`, which puts every line back. `updateTask` with a `title` or `areaId` on a step's task is refused: `conflict`, "This comes from a program. Change it there." `deleteTask` on one is refused: `conflict`, "This comes from a program. Skip it, or change the program." `rescheduleTask` ends by calling `layOutRun` for a step's task.

- [ ] **Step 1: Write the failing tests** in `lines.int.test.ts`, on a step with items `a` (areas A and B) and `b` (area A):

```ts
it('does one line, then the rest, and closes the task on the day of the last', async () => {
	await markDone(t.ctx(), { lineId: aOnA }, { on: '2027-03-10' }, registry);
	expect((await getTask(t.ctx(), taskId)).occurrence).toMatchObject({ linesDone: 1, linesTotal: 3 });
	await markDone(t.ctx(), { occurrenceId, itemId: 'a' }, { on: '2027-03-12' }, registry);
	await markDone(t.ctx(), { lineId: bOnA }, { on: '2027-03-11' }, registry);
	expect(await getTask(t.ctx(), taskId)).toMatchObject({ status: 'done', completedOn: '2027-03-12' });
	expect(changes.map((c) => [c.kind, c.subject])).toEqual([['done', 'A'], ['done', 'B'], ['done', 'A']]);
});
it('does every line when the task is done from This Week, and logs it once', async () => {
	await completeTask(t.ctx(), taskId);
	expect(changes).toHaveLength(3);
	expect((await listLog(t.ctx(), { taskId })).map((e) => e.action)).toEqual(['done']);
});
it('leaves a left-out line alone when the task is done', async () => { /* … its state stays todo, task done */ });
it('calls the step done if anything was done, and skipped if nothing was', async () => { /* 1 done + 2 skipped → done; 3 skipped → skipped, log 'skipped' */ });
it('puts one line back and reopens the task', async () => { /* status todo, log ends with 'reopened', details kept */ });
it('puts every line back when the task is put back', async () => { /* reopenTask */ });
it('corrects a done line without touching the log, and moves the steps that count from it', async () => {
	await correctLine(t.ctx(), aOnA, { on: '2027-03-01' }, registry);
	expect(changes.at(-1)).toMatchObject({ kind: 'corrected', on: '2027-03-01' });
	// the next step, 28 to 42 days after, is now expected 28 days after the step's new last day
});
it('refuses to retitle or delete a step’s task, and lets its notes change', async () => { /* conflict, conflict, ok */ });
it('counts the later steps from where a task was moved by hand', async () => { /* rescheduleTask → next occurrence's expectedOn */ });
it('rolls everything back when the module fails', async () => {
	const failing = testModule({ failOn: 'done' });
	await expect(markDone(t.ctx(), { lineId: aOnA }, {}, failing.registry)).rejects.toThrow();
	expect((await readRun(t.ctx(), p.id, 2027, failing.registry)).occurrences[0].lines[0].state).toBe('todo');
});
it('lets only one of two at once through', async () => {
	const results = await Promise.allSettled([completeTask(t.ctx(), taskId), markDone(t.ctx(), { lineId: aOnA }, {}, registry)]);
	expect(changes.filter((c) => c.lineId === aOnA)).toHaveLength(1);
	expect(results.filter((r) => r.status === 'rejected').length).toBeLessThanOrEqual(1);
});
it('refuses a day that has not come', async () => { /* on: '2027-03-16' → invalid */ });
```

- [ ] **Step 2: Run** them: fail.
- [ ] **Step 3: Implement `lines.ts` and the changes to `tasks.ts`.**
- [ ] **Step 4: Run** integration and `pnpm check`: pass.
- [ ] **Step 5: Commit**: `feat: lines, and a step's task that follows them`

### Task 13: Keeping an item, and asking about something outside a program

**Files:**
- Create: `src/lib/server/services/choices.ts`, `src/lib/server/services/choices.int.test.ts`

**Interfaces:**
- Consumes: `layOutProgram` (Task 11), `checkEntry` (Task 9).
- Produces:
  - `keep(ctx, programId: string, choice: { itemId: string; ruleKey: string; subject: string }): Promise<void>` and `takeBack(ctx, programId, choice)`. Both check that the item belongs to the program (`not_found` otherwise), record or remove the `findingChoice` row with the actor copied as the log copies it, and call `layOutProgram`. Keeping twice changes nothing.
  - `askAbout(ctx, moduleId: string, entry: Entry, registry?): Promise<Finding[]>`: gathers the rules of every run of that module's programs covering `entry.subject` for the entry's year, and the entries as `layOutRun` gathers them, and returns `checkEntry`'s findings.

- [ ] **Step 1: Write the failing tests**

```ts
it('puts a left-out line back in when it is kept, and takes it out again when that is undone', async () => {
	await keep(t.ctx(), p.id, { itemId, ruleKey: 'feed:A', subject: areaA });
	expect(line(await readRun(t.ctx(), p.id, 2027, registry))).toMatchObject({ leftOut: false, findings: [{ kept: true }] });
	await takeBack(t.ctx(), p.id, { itemId, ruleKey: 'feed:A', subject: areaA });
	expect(line(await readRun(t.ctx(), p.id, 2027, registry)).leftOut).toBe(true);
});
it('holds for next year’s run too', async () => { /* readRun for 2028 shows kept */ });
it('does not reopen a step that is already done', async () => { /* step closed with that line left out; keep → occurrence still done, line still todo, task still done */ });
it('says who kept it', async () => { /* findingChoice.actorName */ });
it('tells what an application on its own would meet', async () => {
	expect(await askAbout(t.ctx(), 'test', { on: '2027-03-15', subject: areaA, tags: [], contributions: [{ measure: 'n', amount: 5 }] }, registry))
		.toMatchObject([{ kind: 'limit', effect: 'left_out', figures: { wouldReach: 5, max: 4 } }]);
});
```

- [ ] **Step 2: Run** them: fail.
- [ ] **Step 3: Implement.** The case "does not reopen a step that is already done" is settled in `layOutRun`: it does not refresh the lines of a closed occurrence. Add that there if it is not already so.
- [ ] **Step 4: Run** integration: pass.
- [ ] **Step 5: Commit**: `feat: keep a flagged item, and ask about one outside a program`

### Task 14: The API

**Files:**
- Create: under `src/routes/api/v1/`: `programs/+server.ts`, `programs/[id]/+server.ts`, `programs/[id]/steps/+server.ts`, `programs/[id]/runs/[season]/+server.ts`, `programs/[id]/choices/+server.ts`, `programs/[id]/choices/take-back/+server.ts`, `program-steps/[id]/+server.ts`, `program-steps/[id]/items/+server.ts`, `program-items/[id]/+server.ts`, `lines/[id]/+server.ts`, `lines/[id]/done/+server.ts`, `lines/[id]/skip/+server.ts`, `lines/[id]/put-back/+server.ts`, `occurrences/[id]/items/[itemId]/done/+server.ts`, `…/skip/+server.ts`, `…/put-back/+server.ts`
- Modify: `src/lib/server/api/openapi.ts`, `src/lib/server/api/openapi.test.ts`, `e2e/api.spec.ts`, `README.md` (the API paragraph)

**Interfaces:**
- Consumes: the services of Tasks 10 to 13, with the default registries.
- Produces, each a thin caller in the style of `tasks/[id]/done/+server.ts`:

| Method and address | Service | Body or query |
|---|---|---|
| `GET /programs` | `listPrograms` | `programListQuery` |
| `GET /programs/{id}` | `getProgram` | |
| `POST /programs/{id}/steps` | `addStep` | `stepInput`; 201 |
| `PATCH`, `DELETE /program-steps/{id}` | `updateStep`, `deleteStep` | `stepPatch` |
| `POST /program-steps/{id}/items` | `addItem` | `itemInput`; 201 |
| `PATCH`, `DELETE /program-items/{id}` | `updateItem`, `deleteItem` | `itemPatch` |
| `GET /programs/{id}/runs/{season}` | `readRun` | season: a four-digit year |
| `POST /lines/{id}/done`, `/skip`, `/put-back` | `markDone`, `markSkipped`, `putBack` | `lineDone`, optional |
| `PATCH /lines/{id}` | `correctLine` | `lineCorrection` |
| `POST /occurrences/{id}/items/{itemId}/done`, `/skip`, `/put-back` | the same three, by item | `lineDone`, optional |
| `POST /programs/{id}/choices`, `/choices/take-back` | `keep`, `takeBack` | `{ itemId, ruleKey, subject }` |

- The OpenAPI document describes each, says that a program is made by its module and not through the API, and adds `occurrence` to the task's description. Its opening text gains: "Rainfall is in millimeters."

- [ ] **Step 1: Write the failing tests.** In `openapi.test.ts`: every address in the table is in `paths` with its methods, and the existing check that request bodies match the route schemas covers the new schemas. In `e2e/api.spec.ts`: with a key, `GET /api/v1/programs` answers `{ data: [] }`; `GET /api/v1/programs/nope` answers 404 with `error.code` `not_found`; `GET /api/v1/programs/nope/runs/20x7` answers 422; `POST /api/v1/lines/nope/done` without a key answers 401.
- [ ] **Step 2: Run** `pnpm exec vitest run --project unit src/lib/server/api/openapi.test.ts`: fails.
- [ ] **Step 3: Write the routes and the descriptions.** No route holds a rule.
- [ ] **Step 4: Run** unit, `pnpm check`, `pnpm lint`, `pnpm test:e2e`: pass.
- [ ] **Step 5: Commit**: `feat: programs, runs, lines and choices in the API`

### Task 15: A step's task in This Week and the Calendar

**Files:**
- Modify: `src/lib/components/TaskRow.svelte`, `src/lib/components/DayItem.svelte`, `src/lib/tasks/due-text.ts`, `src/lib/tasks/due-text.test.ts`

**Interfaces:**
- Consumes: `Task.occurrence` (Task 11).
- Produces: `progressText(o: { linesDone: number; linesTotal: number }): string` in `due-text.ts`: `'2 of 4 done'`; `''` when `linesTotal` is 1 or less.

What shows (§8.2):

- A task with an `occurrence` shows its progress text beside the due text and a link "Open" to `occurrence.href`, before the Done button. "Done" still does all of it.
- Its menu has Reschedule only. Edit and Delete are not offered, since the service refuses them.
- Nothing else about the row changes. A task without an `occurrence` renders exactly as before.

- [ ] **Step 1: Write the failing test** in `due-text.test.ts`: `progressText({ linesDone: 2, linesTotal: 4 })` is `'2 of 4 done'`; `{ 0, 1 }` gives `''`.
- [ ] **Step 2: Run** it: fails.
- [ ] **Step 3: Implement the text and the two components.**
- [ ] **Step 4: Check by eye:** there is no module to make such a task, so insert one program, run and occurrence by SQL in a local database (or temporarily register `testModule` in a scratch file that is not committed), open This Week at 1280×800 and 375×812, and confirm the progress text, the link, the shorter menu, the 44px targets and visible focus. Take both screenshots for the owner.
- [ ] **Step 5: Run** unit, `pnpm check`, `pnpm lint`, `pnpm test:e2e`: pass, with no existing end-to-end test edited.
- [ ] **Step 6: Commit**: `feat: show a step's progress in This Week and the Calendar`

### Task 16: Acceptance run

**Files:**
- Create: `src/lib/server/services/engine.acceptance.int.test.ts`
- Modify: `data/README.md` is untouched; `README.md` gains one paragraph under API naming programs, runs, lines and rainfall.

**Interfaces:**
- Consumes: everything above, through services only.

- [ ] **Step 1: Write one test that walks a year** with `testModule({ rules, pairs: true })` and a clock moved by building a new `ctx` for each date. The program: step 1 on a soil milestone (rises to 12.8°C, 14 days either side, fallback `03-01`); step 2, 28 to 42 days after step 1's item `fert`; step 3 on the last spring frost, offset 7; step 4 on `09-15` for 14 days, holding an item tagged `nitrogen`; a `whenever` step on rain below 2.5 mm over 21 days. Rules: nitrogen on area A at most 4 a year, and only from `05-01` to `08-15`. Assert, in order:
  1. After `ensureSeason` for 2027 and 2028 and `layOutAll` on 2027-01-10: four tasks are due on their best-case dates, step 4's nitrogen line is left out with the window's reason, and there is no watering task.
  2. Readings of 13°C from 2027-02-20 to 22, then `refreshMilestones`: step 1's task moves to run from 2027-02-06 to 2027-03-06.
  3. `fert` done on 2027-03-01 through `markDone`: step 2 is expected 2027-03-29, and the module was told once for each line.
  4. Step 2's task done from `completeTask` on 2027-04-20: the log has one `done` entry and the occurrence is done.
  5. `keep` on step 4's line: it is back in, and `readRun`'s totals show it planned.
  6. No rain stored for 21 days before 2027-06-10, then `layOutAll`: a watering task is due. Ten millimeters stored for 2027-06-10, then `layOutAll` on 2027-06-11: it is gone.
  7. `layOutAll` twice more changes no row.
  8. `readRun` for 2028 exists, and a January 2028 line does not count against 2027's limit.
- [ ] **Step 2: Run** it: `pnpm exec vitest run --project integration src/lib/server/services/engine.acceptance.int.test.ts`. Fix what it finds in the task that owns the code, not here.
- [ ] **Step 3: Run everything:** `pnpm lint`, `pnpm check`, `pnpm exec vitest run --project unit`, `pnpm exec vitest run --project integration`, `pnpm test:e2e`, `pnpm data:validate`. All pass.
- [ ] **Step 4: Confirm the foundation is untouched:** `git diff main --stat -- 'src/**/*.test.ts' 'e2e/*.spec.ts'` shows changes only in the files this plan names, and in those only additions or the edits Tasks 2, 3 and 11 allow. List anything else for the owner.
- [ ] **Step 5: Commit**: `test: task engine acceptance run`

---

## What this plan does not build

- Any module, program screen or launcher entry. Those are the Lawn plan.
- A repeating trigger, a count-back rule, a program that runs once (§2).
- Go or no-go from today's weather.

# Home Turf Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the Home Turf foundation: a self-hostable SvelteKit app with a desktop-style shell, accounts, a yard profile, an event-anchored task engine, This Week and Calendar tools, soil temperature, a data-file loader and an API.

**Architecture:** One SvelteKit 3 app on Postgres. All rules live in server-side service modules that take a `Ctx` (database, actor, clock); pages (load functions and form actions) and `/api/v1` routes are thin callers of those services. Background jobs run in the same process through pg-boss.

**Tech Stack:** SvelteKit 3, Svelte 5, TypeScript, Tailwind 4, shadcn-svelte, Drizzle + postgres.js, Better Auth (+ `@better-auth/api-key`), pg-boss, Zod 4, sveltekit-superforms, Vitest, Playwright, devenv + direnv, Docker.

**Spec:** `docs/superpowers/specs/2026-12-31-home-turf-design.md` (sections 6 to 8 are this plan's scope; the sketch it references is in `docs/superpowers/specs/assets/`). Read both before starting any task.

## Global Constraints

- Node 26, pnpm. Pin every dependency to the current stable release at install time; never a beta or `next` tag.
- SvelteKit remote functions are still experimental: do not use them. Pages use load functions and form actions.
- Follow whatever `sv create` generates for config location and the lib import alias (SvelteKit 3 uses `#lib` and puts config in `vite.config.js`). Paths in this plan are repo-relative and unaffected.
- Business logic lives only in `src/lib/server/services/`. A page or API route that contains a rule is a defect.
- Every service function takes `ctx: Ctx` first and reads time from `ctx.now`, never `new Date()`.
- Due dates and event dates are calendar dates (`'YYYY-MM-DD'` strings) in the yard's time zone, with no time of day.
- Temperature is stored in degrees Celsius. Only `src/lib/units.ts` converts or formats a unit; the interface shows US customary (°F).
- The API covers everything the app tracks and never administration (accounts, invites, API keys).
- The launcher shows only tools that exist: This Week, Calendar, Settings. One tool is open at a time; windows are not draggable.
- The lawn pattern changes once a day on its own. There is no setting to choose it.
- Buttons: yellow for the main action, green for "done", white otherwise, red for destructive. Each has a solid lower edge that presses down on click.
- Quality bar: WCAG AA contrast, full keyboard use with visible focus, 44px tap targets on phones, no functional text under 12px, colour never the only signal.
- All artwork is original. No text is copied from Clemson or any other source.
- Owner refinements that override the sketch: panels are near-white with only a hint of warmth (tan for small accents only); icons and drawings carry more detail than the sketch; the lawn has real grass texture.
- Commit after every task with the message given. Never commit `.env`.

## Review Focus

1. **Leap days and year rollover.** A frost date of `02-29` in a non-leap year resolves to February 28, and next year's frost events exist without anyone opening the app. (Tasks 3, 9, 13)
2. **Yard time zone against a UTC server.** At 03:30 UTC on March 1 a New York yard's "today" is February 28; This Week and overdue logic use the yard's date. (Tasks 3, 11)
3. **Event dates that disagree.** Confirming an end before the start is rejected; deleting an event leaves its anchored tasks on their current dates, unanchored. (Tasks 9, 10)
4. **Outside services failing.** Open-Meteo down, slow, or returning nulls never crashes the app or blocks setup: the last reading stays on screen with its date, and setup accepts typed coordinates. (Tasks 7, 13)
5. **Bad or hostile input at the edges.** A malformed data file is skipped with a logged error instead of stopping startup; a revoked or unknown API key gets a 401; a key never reaches an administration page. (Tasks 14, 15)

---

## File Structure

```
devenv.nix  devenv.yaml  .envrc  .env.example  Dockerfile  compose.yaml
data/                              reference YAML (empty until Lawn)
static/geo/                        zone boundaries + NOTICE.md
static/art/                        drawings (SVG)
e2e/                               Playwright specs
scripts/build-zone-map.ts          one-off data build
src/cli.ts                         server commands (reset-password)
src/hooks.server.ts                init (migrate, load data, jobs), auth, guards
src/lib/dates.ts  units.ts         pure helpers
src/lib/schemas/                   Zod schemas shared by forms and API
src/lib/shell/                     tools.ts, lawn-pattern.ts
src/lib/tasks/anchor.ts            pure due-window rules
src/lib/calendar/month.ts          pure month layout
src/lib/components/ui/             shadcn-svelte components (restyled)
src/lib/components/shell/          TopBar, Launcher, ToolWindow, LawnBackground
src/lib/components/               feature components (TaskRow, MonthGrid, ZoneMap…)
src/lib/server/context.ts          Ctx, Actor, AppError
src/lib/server/db/                 index.ts, schema.ts, auth.schema.ts, migrate.ts
src/lib/server/auth/               auth.ts, signup-gate.ts
src/lib/server/services/           accounts, apiKeys, yard, areas, events, tasks, log, soil, catalog
src/lib/server/geo/                geocoding.ts, zones.ts
src/lib/server/soil/open-meteo.ts
src/lib/server/jobs/index.ts
src/lib/server/catalog/            kinds.ts, files.ts
src/lib/server/api/                respond.ts, openapi.ts
src/lib/server/testing/db.ts       test database helper
src/routes/(auth)/                 setup, login, invite/[token]
src/routes/(app)/                  home, week, calendar, settings/*
src/routes/api/v1/                 JSON API
src/routes/healthz/+server.ts
```

Unit tests sit beside their file as `*.test.ts`. Tests that need Postgres are `*.int.test.ts`.

---

### Task 1: Dev environment and scaffold

**Files:**
- Create: `devenv.nix`, `devenv.yaml`, `.envrc`, `.gitignore`, `.env.example`, the SvelteKit scaffold, `src/routes/healthz/+server.ts`
- Modify: `README.md` (add a "Developing" section)

**Interfaces:**
- Produces: package scripts `dev`, `build`, `check`, `lint`, `format`, `test:unit`, `test:integration`, `test:e2e`, `test`, `db:generate`, `db:migrate`, `data:validate`; devenv scripts `dev`, `tests`, `lint`, `db-migrate`, `data-validate`; `GET /healthz` → `200 {"ok":true}`.

- [ ] **Step 1: Create the devenv files**

Run `devenv init` and keep the `.envrc` and `devenv.yaml` it generates. Add the `git-hooks` input (`url: github:cachix/git-hooks.nix`) to `devenv.yaml`. In `devenv.nix` set:

- `languages.javascript.enable = true`, `.package` = the nixpkgs Node 26 package, `.pnpm.enable = true`, `.pnpm.install.enable = true`
- `services.postgres = { enable = true; listen_addresses = "127.0.0.1"; port = 5433; initialDatabases = [ { name = "home_turf"; } ]; }`
- `env.DATABASE_URL` and `env.TEST_DATABASE_URL` pointing at `127.0.0.1:5433` (databases `home_turf` and `postgres`), `env.ORIGIN = "http://localhost:5173"`
- `scripts.dev`, `scripts.tests`, `scripts.lint`, `scripts.db-migrate`, `scripts.data-validate`, each running the matching `pnpm` script
- `processes.app.exec = "pnpm dev"`
- `git-hooks.hooks.lint = { enable = true; name = "lint"; entry = "pnpm run lint"; language = "system"; pass_filenames = false; }`

- [ ] **Step 2: Verify the shell loads**

Run: `direnv allow && node --version && pnpm --version`
Expected: `v26.` followed by a pnpm version, with no errors.

- [ ] **Step 3: Scaffold the app into the existing repo**

```bash
cp README.md /tmp/README.keep.md
pnpm dlx sv create . --template minimal --types ts --no-add-ons --no-dir-check --install pnpm
pnpm dlx sv add tailwindcss prettier eslint playwright \
  vitest="usages:unit,component" sveltekit-adapter="adapter:node" \
  drizzle="database:postgresql+client:postgres.js" --install pnpm
cp /tmp/README.keep.md README.md
```

Delete any demo routes and the `docker-compose` file the Drizzle add-on may write. Move Playwright specs to `e2e/`.

- [ ] **Step 4: Configure tests, scripts and ignores**

In the Vitest config define two projects: `unit` (includes `src/**/*.test.ts`, excludes `*.int.test.ts`) and `integration` (includes `src/**/*.int.test.ts`, runs files serially). Add the package scripts listed under Interfaces; `data:validate` may be a stub that exits 0 until Task 14. `.gitignore` must include `node_modules`, `.svelte-kit`, `build`, `.env`, `.env.*` (except `.env.example`), `.devenv*`, `.direnv`, `.superpowers/`, `test-results`, `tmp/`.

- [ ] **Step 5: Write the failing health test** in `e2e/health.spec.ts`

```ts
test('healthz answers', async ({ request }) => {
  const res = await request.get('/healthz');
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
});
```

- [ ] **Step 6: Run it** — `pnpm test:e2e` — Expected: FAIL (404).

- [ ] **Step 7: Implement `GET /healthz`** returning `json({ ok: true })`. Task 2 adds the database check.

- [ ] **Step 8: Run everything**

Run: `pnpm check && pnpm lint && pnpm test:unit && pnpm test:e2e`
Expected: all pass. Then `devenv up` and open `http://localhost:5173/healthz`.

- [ ] **Step 9: Document and commit**

README "Developing": install nix, devenv and direnv; `direnv allow`; `devenv up`; the scripts.

```bash
git add -A && git commit -m "chore: scaffold SvelteKit app with devenv and direnv"
```

---

### Task 2: GitHub tracking

**Files:**
- Create: `.github/ISSUE_TEMPLATE/bug.yml`, `feature.yml`, `data-entry.yml`, `.github/pull_request_template.md`, `CONTRIBUTING.md`

**Interfaces:**
- Produces: milestones `1 Foundation` … `7 Home Assistant`; a tracking issue for the foundation with one sub-issue per task in this plan. Later tasks reference their issue number in commits.

- [ ] **Step 1: Create labels and milestones** with `gh` against `matthewfurr/home-turf`

Labels: `type:bug`, `type:feature`, `type:data`, `type:chore`, `area:infra`, `area:shell`, `area:auth`, `area:tasks`, `area:calendar`, `area:data`, `area:api`, `area:lawn`, `area:plants`, `area:beds`.
Milestones: `1 Foundation`, `2 Lawn`, `3 Plants and trees`, `4 Beds`, `5 Reminders`, `6 AI helper`, `7 Home Assistant`.

- [ ] **Step 2: Create the board and the foundation epic**

`gh project create --owner matthewfurr --title "Home Turf"`. Create the tracking issue "Foundation" in milestone `1 Foundation`, then one issue per task in this plan (title = task name) and attach each as a sub-issue (`POST /repos/{owner}/{repo}/issues/{n}/sub_issues` with `sub_issue_id`). Add all of them to the board.

- [ ] **Step 3: Verify**

Run: `gh issue list --milestone "1 Foundation" --limit 50 | wc -l`
Expected: 19 (18 tasks + the tracking issue).

- [ ] **Step 4: Write the templates and CONTRIBUTING**

`data-entry.yml` asks for the kind, the entry, and a source link, and states that text must be in the contributor's own words. CONTRIBUTING covers dev setup (points at README), running tests, and the rule that reference data cites its source.

- [ ] **Step 5: Commit**

```bash
git add .github CONTRIBUTING.md && git commit -m "chore: add issue templates and contributing guide"
```

---

### Task 3: Database, context and date helpers

**Files:**
- Create: `src/lib/server/db/index.ts`, `src/lib/server/db/schema.ts`, `src/lib/server/db/migrate.ts`, `src/lib/server/context.ts`, `src/lib/server/testing/db.ts`, `src/lib/dates.ts`, `src/lib/units.ts`
- Modify: `src/hooks.server.ts`, `src/routes/healthz/+server.ts`
- Test: `src/lib/dates.test.ts`, `src/lib/units.test.ts`, `src/lib/server/db/migrate.int.test.ts`

**Interfaces:**
- Produces:

```ts
// src/lib/dates.ts
export type PlainDate = string; // 'YYYY-MM-DD'
export function addDays(d: PlainDate, n: number): PlainDate;
export function diffDays(a: PlainDate, b: PlainDate): number; // b - a
export function todayInZone(now: Date, timeZone: string): PlainDate;
export function monthDayInYear(monthDay: string, year: number): PlainDate; // 'MM-DD'

// src/lib/units.ts
export type UnitSystem = 'us';
export function celsiusToFahrenheit(c: number): number;
export function formatTemperature(celsius: number, system?: UnitSystem): string;

// src/lib/server/context.ts
export type Actor =
  | { type: 'user'; id: string; name: string; role: 'owner' | 'member' }
  | { type: 'api_key'; id: string; name: string }
  | { type: 'system' };
export type Ctx = { db: Db; actor: Actor; now: Date };
export type ErrorCode = 'invalid' | 'not_found' | 'forbidden' | 'conflict' | 'unauthorized' | 'unavailable';
export class AppError extends Error {
  constructor(public code: ErrorCode, message: string, public fields?: Record<string, string>);
}
export function requireOwner(ctx: Ctx): void; // throws AppError('forbidden') otherwise

// src/lib/server/db/index.ts
export type Db; export const db: Db;
// src/lib/server/db/migrate.ts
export async function migrate(db: Db): Promise<void>;
// src/lib/server/testing/db.ts
export async function setupTestDb(): Promise<{
  db: Db;
  ctx(actor?: Actor, now?: Date): Ctx; // defaults: owner user, 2027-03-15T16:00:00Z
  drop(): Promise<void>;
}>;
```

- [ ] **Step 1: Write the failing date and unit tests**

```ts
// dates.test.ts
expect(addDays('2027-02-27', 3)).toBe('2027-03-02');
expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
expect(diffDays('2027-04-02', '2027-04-10')).toBe(8);
expect(todayInZone(new Date('2027-03-01T03:30:00Z'), 'America/New_York')).toBe('2027-02-28');
expect(todayInZone(new Date('2027-03-01T05:30:00Z'), 'America/New_York')).toBe('2027-03-01');
expect(monthDayInYear('03-20', 2027)).toBe('2027-03-20');
expect(monthDayInYear('02-29', 2027)).toBe('2027-02-28');
expect(monthDayInYear('02-29', 2028)).toBe('2028-02-29');

// units.test.ts
expect(celsiusToFahrenheit(12.8)).toBeCloseTo(55.04, 2);
expect(formatTemperature(14.44)).toBe('58°F');
expect(formatTemperature(-1.2)).toBe('30°F');
```

- [ ] **Step 2: Run** `pnpm test:unit` — Expected: FAIL, functions not defined.

- [ ] **Step 3: Implement `dates.ts` and `units.ts`.** Do date arithmetic on UTC midnights; get the zone's date from `Intl.DateTimeFormat` parts. `formatTemperature` rounds to a whole degree.

- [ ] **Step 4: Run** `pnpm test:unit` — Expected: PASS.

- [ ] **Step 5: Write the failing migration test** in `migrate.int.test.ts`

```ts
const t = await setupTestDb();
const rows = await t.db.execute(sql`select 1 as one`);
expect(rows[0].one).toBe(1);
await migrate(t.db); // running twice is a no-op
await t.drop();
```

- [ ] **Step 6: Implement `db/index.ts`, `migrate.ts`, `context.ts` and `testing/db.ts`.**

`setupTestDb` connects with `TEST_DATABASE_URL`, creates a database named `ht_test_<random>`, runs `migrate`, and `drop()` removes it. `migrate` uses Drizzle's postgres-js migrator against the `drizzle/` folder. In `hooks.server.ts` export `init`, which calls `migrate(db)` unless SvelteKit is building. Make `/healthz` run `select 1` and return 503 `{ ok: false }` if it throws.

- [ ] **Step 7: Run** `pnpm test:integration && pnpm test:e2e` — Expected: PASS.

- [ ] **Step 8: Commit** — `git commit -am "feat: database, context and date helpers"` (after `git add -A`).

---

### Task 4: Look and shell

**Files:**
- Create: `src/lib/shell/tools.ts`, `src/lib/shell/lawn-pattern.ts`, `src/lib/components/shell/{TopBar,Launcher,ToolWindow,LawnBackground}.svelte`, `src/lib/components/ui/*` (via shadcn-svelte), `static/art/tool-{week,calendar,settings}.svg`, `static/manifest.webmanifest`, `static/icons/*`, `src/routes/(app)/+layout.svelte`, `src/routes/(app)/home/+page.svelte`, `src/routes/(app)/week/+page.svelte` (placeholder)
- Modify: `src/routes/layout.css`, `src/app.html`
- Test: `src/lib/shell/lawn-pattern.test.ts`, `src/lib/shell/tools.test.ts`, `e2e/shell.spec.ts`

**Interfaces:**
- Produces:

```ts
// src/lib/shell/tools.ts
export type ToolDef = { id: 'week' | 'calendar' | 'settings'; label: string; href: string; art: string };
export const tools: readonly ToolDef[]; // exactly: This week → /week, Calendar → /calendar, Settings → /settings

// src/lib/shell/lawn-pattern.ts
export const LAWN_PATTERNS = ['stripes', 'diagonal', 'checkerboard', 'diamonds'] as const;
export type LawnPattern = (typeof LAWN_PATTERNS)[number];
export function patternForDate(date: PlainDate): LawnPattern;
```

Components: `<ToolWindow title art>` (slot for content, a Home link shown below 768px), `<Launcher {tools} current>`, `<TopBar date zone soil user>`, `<LawnBackground pattern>`. Button variants on the shadcn `Button`: `default`, `primary`, `done`, `destructive`; sizes `default`, `sm`.

- [ ] **Step 1: Write the failing pattern tests**

```ts
test('same date, same pattern', () => {
  expect(patternForDate('2027-03-15')).toBe(patternForDate('2027-03-15'));
});
test('never the same two days running, and all four appear', () => {
  const seen = new Set<string>();
  let prev = patternForDate('2026-12-31');
  for (let i = 1; i <= 366; i++) {
    const p = patternForDate(addDays('2026-12-31', i));
    expect(p).not.toBe(prev);
    seen.add(p); prev = p;
  }
  expect(seen.size).toBe(4);
});
test('launcher lists only built tools', () => {
  expect(tools.map((t) => t.href)).toEqual(['/week', '/calendar', '/settings']);
});
```

- [ ] **Step 2: Run** `pnpm test:unit` — Expected: FAIL.

- [ ] **Step 3: Implement `tools.ts` and `patternForDate`**

Algorithm (not determined by the tests): number days from 1970-01-01; group them in blocks of four. Each block is a permutation of the four patterns produced by a Fisher–Yates shuffle seeded with the block number (any small deterministic PRNG, such as mulberry32). If a block's first pattern equals the previous block's last, swap the block's first two entries. The pattern for a day is its block's entry at `day % 4`.

- [ ] **Step 4: Run** `pnpm test:unit` — Expected: PASS.

- [ ] **Step 5: Install components and define the tokens**

Run `pnpm dlx shadcn-svelte@latest init` (global CSS `src/routes/layout.css`), then add: `button input label textarea select checkbox dialog popover calendar dropdown-menu badge alert tabs sonner form`. In `layout.css` define theme tokens for: ink, panel (near-white, slightly warm), tan accent, line, two lawn greens, primary yellow and its edge, done green and its edge, danger red and its edge, and the three area colours (lawn, beds, plants). Restyle `Button` to the four variants with a 2px border, a 4px solid lower edge, a 1px lift on hover and a 3px press on `:active`; honour `prefers-reduced-motion` by dropping the transition.

- [ ] **Step 6: Build the shell**

`(app)/+layout.svelte` renders `LawnBackground` (pattern from `patternForDate(today)`, passed from the layout's server load), `TopBar`, and at 768px and wider the `Launcher` in a left column beside the page. `home/+page.svelte` shows the launcher as an icon grid (this is the phone home screen). `week/+page.svelte` is a `ToolWindow` titled "This week" with placeholder text. `/` redirects to `/week`. The lawn needs a visible grass texture under each pattern, kept subtle. Draw the three tool icons in the outlined style with shading and fine detail. Add the web manifest (name "Home Turf", `display: standalone`, icons 192 and 512) and link it in `app.html`.

- [ ] **Step 7: Write the shell e2e test** in `e2e/shell.spec.ts` (uses `@axe-core/playwright`)

```ts
test('desktop shows launcher beside the window', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/week');
  await expect(page.getByRole('navigation', { name: 'Tools' }).getByRole('link')).toHaveText(['This week', 'Calendar', 'Settings']);
  await expect(page.getByRole('heading', { name: 'This week' })).toBeVisible();
});
test('phone opens a tool full screen with a way home', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/week');
  await expect(page.getByRole('navigation', { name: 'Tools' })).toBeHidden();
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page).toHaveURL(/\/home$/);
});
test('no accessibility violations', async ({ page }) => {
  await page.goto('/week');
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(results.violations).toEqual([]);
});
```

- [ ] **Step 8: Run** `pnpm test:e2e` — Expected: PASS.

- [ ] **Step 9: Owner checkpoint**

Take screenshots of `/week` and `/home` at 1280×800 and 375×812 and show them to the owner. Ask specifically about the three refinements: off-white tone, icon detail, lawn texture. Apply their notes before moving on.

- [ ] **Step 10: Commit** — `git add -A && git commit -m "feat: desktop shell, buttons and lawn background"`

---

### Task 5: Accounts and first run

**Files:**
- Create: `src/lib/server/auth/auth.ts`, `src/lib/server/auth/signup-gate.ts`, `src/lib/server/db/auth.schema.ts` (generated), `src/lib/server/services/accounts.ts`, `src/lib/schemas/accounts.ts`, `src/routes/(auth)/setup/+page.{svelte,server.ts}`, `src/routes/(auth)/login/+page.{svelte,server.ts}`, `src/routes/(app)/logout/+server.ts`
- Modify: `src/hooks.server.ts`, `src/app.d.ts`, `src/lib/server/db/schema.ts`
- Test: `src/lib/server/services/accounts.int.test.ts`, `e2e/setup.spec.ts`

**Interfaces:**
- Consumes: `Ctx`, `AppError`, `setupTestDb`.
- Produces:

```ts
// signup-gate.ts
export function withSignupAllowed<T>(fn: () => Promise<T>): Promise<T>;
export function isSignupAllowed(): boolean;

// auth/auth.ts
export function getAuth(db: Db): Auth; // one instance per database, memoised; the app and tests both use it

// services/accounts.ts
export async function userCount(db: Db): Promise<number>;
export async function createOwner(db: Db, input: NewAccount): Promise<{ id: string }>; // conflict if any user exists
// NewAccount = { name: string; email: string; password: string } — password 8..128 chars

// app.d.ts
interface Locals { actor: Actor | null }
```

- [ ] **Step 1: Configure Better Auth**

Install `better-auth` and `@better-auth/drizzle-adapter`. In `auth.ts`: Drizzle adapter with `provider: "pg"`, `emailAndPassword.enabled`, a `role` additional field on `user` (`'owner' | 'member'`, default `'member'`, not settable from input), a `before` hook that rejects `/sign-up/email` with 403 unless `isSignupAllowed()`, and `sveltekitCookies(getRequestEvent)` as the last plugin. `signup-gate.ts` uses `AsyncLocalStorage`. Generate the schema with `pnpm dlx auth@latest generate` into `auth.schema.ts`, re-export it from `schema.ts`, then `pnpm db:generate`.

- [ ] **Step 2: Write the failing service tests**

```ts
test('first account becomes the owner', async () => {
  const { id } = await createOwner(t.db, { name: 'Sam', email: 'sam@example.com', password: 'correct horse' });
  const [u] = await t.db.select().from(user).where(eq(user.id, id));
  expect(u.role).toBe('owner');
  expect(await userCount(t.db)).toBe(1);
});
test('a second owner cannot be created', async () => {
  await expect(createOwner(t.db, { name: 'X', email: 'x@example.com', password: 'correct horse' }))
    .rejects.toMatchObject({ code: 'conflict' });
});
test('the public sign-up endpoint is closed', async () => {
  const res = await getAuth(t.db).handler(new Request('http://localhost/api/auth/sign-up/email', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Eve', email: 'eve@example.com', password: 'correct horse' })
  }));
  expect(res.status).toBe(403);
  expect(await userCount(t.db)).toBe(1);
});
test('a short password is rejected', async () => { /* fresh db; password 'short' → code 'invalid' */ });
```

- [ ] **Step 3: Run** `pnpm test:integration` — Expected: FAIL.

- [ ] **Step 4: Implement `accounts.ts`.** `createOwner` validates with the Zod schema, checks `userCount`, calls `getAuth(db).api.signUpEmail` inside `withSignupAllowed`, then sets `role = 'owner'`.

- [ ] **Step 5: Run** `pnpm test:integration` — Expected: PASS.

- [ ] **Step 6: Wire hooks and pages**

`hooks.server.ts` `handle`: mount `svelteKitHandler`; read the session and set `event.locals.actor`; then guard: no users → everything except `/setup`, `/healthz` and static assets redirects to `/setup`; signed out → `(app)` routes redirect to `/login`; signed in → `/setup` and `/login` redirect to `/week`. Build `/setup` (name, email, password → `createOwner`, then sign in and go to `/setup/yard`, which Task 6 builds; until then go to `/week`), `/login`, and `POST /logout`. Show the signed-in user's name and a sign-out item in the `TopBar` menu.

- [ ] **Step 7: Write and run the e2e test** `e2e/setup.spec.ts`: on a fresh database `/` lands on `/setup`; submitting it lands in the app; signing out and visiting `/week` lands on `/login`; signing back in works. Give e2e runs their own database, reset before the suite, and update `e2e/shell.spec.ts` to sign in first.

Run: `pnpm test:e2e` — Expected: PASS.

- [ ] **Step 8: Commit** — `git add -A && git commit -m "feat: owner setup, sign-in and route guards"`

---

### Task 6: Household members and password reset

**Files:**
- Create: `src/cli.ts`, `src/routes/(app)/settings/+layout.svelte`, `src/routes/(app)/settings/+page.server.ts` (redirects to `/settings/yard`), `src/routes/(app)/settings/accounts/+page.{svelte,server.ts}`, `src/routes/(auth)/invite/[token]/+page.{svelte,server.ts}`
- Modify: `src/lib/server/services/accounts.ts`, `src/lib/server/db/schema.ts`, `package.json` (script `cli`)
- Test: extend `accounts.int.test.ts`; `e2e/invite.spec.ts`

**Interfaces:**
- Produces:

```ts
export async function createInvite(ctx: Ctx): Promise<{ id: string; token: string; expiresAt: Date }>; // owner only
export async function listInvites(ctx: Ctx): Promise<Array<{ id: string; expiresAt: Date; acceptedAt: Date | null }>>;
export async function revokeInvite(ctx: Ctx, id: string): Promise<void>;
export async function acceptInvite(db: Db, token: string, input: NewAccount, now: Date): Promise<{ id: string }>;
export async function listMembers(ctx: Ctx): Promise<Array<{ id: string; name: string; email: string; role: 'owner' | 'member' }>>;
export async function removeMember(ctx: Ctx, userId: string): Promise<void>; // owner only; cannot remove self
export async function resetPassword(db: Db, email: string): Promise<string>; // returns the new password
```

Table `invite`: `id`, `token_hash` (unique), `created_by`, `expires_at`, `accepted_at`, `accepted_by`. Tokens are 32 random bytes, base64url; only the SHA-256 hash is stored. Invites expire after 7 days.

- [ ] **Step 1: Write the failing tests**

```ts
test('an invite creates a member', async () => {
  const inv = await createInvite(t.ctx());
  const { id } = await acceptInvite(t.db, inv.token, { name: 'Jo', email: 'jo@example.com', password: 'correct horse' }, t.ctx().now);
  expect((await listMembers(t.ctx())).find((m) => m.id === id)?.role).toBe('member');
});
test('an invite works once', async () => { /* second acceptInvite with same token → code 'not_found' */ });
test('an invite expires after 7 days', async () => {
  const inv = await createInvite(t.ctx());
  const later = new Date(t.ctx().now.getTime() + 7 * 86_400_000 + 1000);
  await expect(acceptInvite(t.db, inv.token, account, later)).rejects.toMatchObject({ code: 'not_found' });
});
test('members cannot invite or remove', async () => { /* ctx(member) → code 'forbidden' for createInvite, removeMember */ });
test('the owner cannot remove themselves', async () => { /* code 'invalid' */ });
test('reset gives a working password and ends sessions', async () => {
  const pw = await resetPassword(t.db, 'jo@example.com');
  expect(pw.length).toBeGreaterThanOrEqual(16);
  // sign in with pw succeeds; the old password fails; jo's session rows are gone
});
test('reset for an unknown email fails', async () => { /* code 'not_found' */ });
```

- [ ] **Step 2: Run** `pnpm test:integration` — Expected: FAIL.

- [ ] **Step 3: Implement.** `acceptInvite` signs up inside `withSignupAllowed` and marks the invite accepted in the same transaction. `resetPassword` hashes through Better Auth's own context (`(await getAuth(db).$context).password.hash`) and its internal adapter's `updatePassword`, then deletes that user's sessions. `src/cli.ts` handles `reset-password <email>` and prints the new password once; `pnpm cli reset-password a@b.c` runs it.

- [ ] **Step 4: Run** `pnpm test:integration` — Expected: PASS.

- [ ] **Step 5: Build the pages.** `/settings` has side navigation (Yard, Areas, Accounts, API keys); Accounts and API keys are visible to the owner only and their server loads call `requireOwner`. Accounts lists members, creates an invite and shows its link (`<ORIGIN>/invite/<token>`) once with a copy button, and lists open invites with revoke. `/invite/[token]` shows name, email and password fields, or "This invite link is no longer valid" for a bad, used or expired token.

- [ ] **Step 6: Write and run** `e2e/invite.spec.ts`: owner creates an invite; a second browser context accepts it and reaches `/week`; that member gets a 403 at `/settings/accounts`; a second visit to the link shows the "no longer valid" message.

- [ ] **Step 7: Commit** — `git add -A && git commit -m "feat: invites, members and password reset command"`

---

### Task 7: Yard profile

**Files:**
- Create: `src/lib/schemas/yard.ts`, `src/lib/server/services/yard.ts`, `src/lib/server/geo/geocoding.ts`, `src/routes/(auth)/setup/yard/+page.{svelte,server.ts}`, `src/routes/(app)/settings/yard/+page.{svelte,server.ts}`, `src/lib/components/YardForm.svelte`, `src/lib/components/MonthDayPicker.svelte`
- Modify: `src/lib/server/db/schema.ts`, `src/hooks.server.ts`, `src/lib/components/shell/TopBar.svelte`
- Test: `src/lib/schemas/yard.test.ts`, `src/lib/server/geo/geocoding.test.ts`, `src/lib/server/services/yard.int.test.ts`, `e2e/yard.spec.ts`

**Interfaces:**
- Produces:

```ts
// schemas/yard.ts
export const yardInput: z.ZodType<YardInput>;
export type YardInput = {
  name: string;            // 1..80
  placeName: string;       // 1..120
  latitude: number;        // -90..90
  longitude: number;       // -180..180
  timeZone: string;        // valid IANA zone
  hardinessZone: string;   // /^(1[0-3]|[1-9])[ab]$/
  lastSpringFrost: string; // 'MM-DD', a real month-day
  firstFallFrost: string;  // 'MM-DD'
};
export type Yard = YardInput & { updatedAt: Date };

// services/yard.ts
export async function getYard(ctx: Ctx): Promise<Yard | null>;
export async function saveYard(ctx: Ctx, input: YardInput): Promise<Yard>;
export async function yardToday(ctx: Ctx): Promise<PlainDate>; // today in the yard's zone; UTC date if no yard

// geo/geocoding.ts
export type Place = { name: string; admin1?: string; latitude: number; longitude: number; timeZone: string };
export async function searchPlaces(query: string, fetchFn?: typeof fetch): Promise<Place[]>;
```

Table `yard` holds a single row (`id = 1`).

- [ ] **Step 1: Write the failing tests**

```ts
// yard.test.ts — schema
const ok = { name: 'Home', placeName: 'Columbia, South Carolina', latitude: 34.0, longitude: -81.03,
  timeZone: 'America/New_York', hardinessZone: '8b', lastSpringFrost: '03-20', firstFallFrost: '11-10' };
expect(yardInput.safeParse(ok).success).toBe(true);
for (const bad of [{ hardinessZone: '8' }, { hardinessZone: '14a' }, { lastSpringFrost: '02-30' },
  { lastSpringFrost: '3-20' }, { timeZone: 'Mars/Olympus' }, { latitude: 91 }])
  expect(yardInput.safeParse({ ...ok, ...bad }).success).toBe(false);
expect(yardInput.safeParse({ ...ok, lastSpringFrost: '02-29' }).success).toBe(true);

// geocoding.test.ts — with a stub fetch
// calls https://geocoding-api.open-meteo.com/v1/search with name=<query>, count=8, countryCode=US
// maps {name, admin1, latitude, longitude, timezone} → Place
// a response with no "results" key → []
// a rejected fetch, a non-200 or a 5-second timeout → throws AppError with code 'unavailable'

// yard.int.test.ts
expect(await getYard(t.ctx())).toBeNull();
await saveYard(t.ctx(), ok);
expect((await getYard(t.ctx()))?.hardinessZone).toBe('8b');
await saveYard(t.ctx(), { ...ok, name: 'Our yard' }); // still one row
expect(await yardToday(t.ctx(undefined, new Date('2027-03-01T03:30:00Z')))).toBe('2027-02-28');
```

- [ ] **Step 2: Run** `pnpm test:unit && pnpm test:integration` — Expected: FAIL.

- [ ] **Step 3: Implement.** `saveYard` upserts row 1.

- [ ] **Step 4: Run** — Expected: PASS.

- [ ] **Step 5: Build the form.** `YardForm` has: a place search box that lists matches and fills place name, coordinates and time zone; if the search is unavailable it says so and shows latitude, longitude and time zone fields to type into. Zone is a labelled select of `1a`…`13b` (Task 8 puts the map above it). `MonthDayPicker` wraps the shadcn calendar in a popover and yields `'MM-DD'`; use it for both frost dates, each with a link to a frost-date lookup. `/setup/yard` uses the form after owner creation; `/settings/yard` edits it. The `(app)` layout load now takes today's date from `yardToday`. Extend the guard: signed in with no yard → redirect to `/setup/yard`. `TopBar` shows today's date in the yard's zone and the zone.

- [ ] **Step 6: Write and run** `e2e/yard.spec.ts`: after owner setup the app lands on `/setup/yard`; with the geocoding call routed to a stub, picking a place, a zone and two dates lands on `/week` and the top bar shows "Zone 8b"; with the stub failing, typed coordinates still complete setup.

- [ ] **Step 7: Commit** — `git add -A && git commit -m "feat: yard profile with place search and frost dates"`

---

### Task 8: Zone map

**Files:**
- Create: `scripts/build-zone-map.ts`, `static/geo/phz-2023.topojson`, `static/geo/NOTICE.md`, `src/lib/geo/zones.ts`, `src/lib/components/ZoneMap.svelte`, `docs/decisions/0001-zone-map-data.md`
- Modify: `src/lib/components/YardForm.svelte`
- Test: `src/lib/geo/zones.test.ts`, extend `e2e/yard.spec.ts`

**Interfaces:**
- Produces:

```ts
// src/lib/geo/zones.ts
export function zoneAt(topology: Topology, longitude: number, latitude: number): string | null;
```

`<ZoneMap {latitude} {longitude} bind:value />` where `value` is a zone such as `'8b'` or `null`.

- [ ] **Step 1: Record the data terms**

Write `docs/decisions/0001-zone-map-data.md`. Facts checked on 2026-12-31 at `https://prism.oregonstate.edu/phzm` and `https://prism.oregonstate.edu/terms`: the 2023 datasets "may be freely reproduced and redistributed"; they remain Oregon State University's property; an altered copy must carry a prominent disclaimer that it is not the official USDA Plant Hardiness Zone Map and must not show the USDA-ARS or OSU logos; references must give the name, URL and access date. Re-read both pages before building. **If the terms have changed so that redistribution is no longer allowed, stop and ask the owner. Do not replace the map with a typed field.**

- [ ] **Step 2: Write the failing test** with a hand-made two-polygon topology

```ts
const topo = /* two unit squares: x 0..1 → zone '8a', x 1..2 → zone '8b' */;
expect(zoneAt(topo, 0.5, 0.5)).toBe('8a');
expect(zoneAt(topo, 1.5, 0.5)).toBe('8b');
expect(zoneAt(topo, 5, 5)).toBeNull();
```

- [ ] **Step 3: Run** `pnpm test:unit` — Expected: FAIL.

- [ ] **Step 4: Implement `zoneAt`** with `topojson-client` and `d3-geo`'s `geoContains`. Run the test — Expected: PASS.

- [ ] **Step 5: Build the data file.** `scripts/build-zone-map.ts` downloads the four shapefile archives from `https://prism.oregonstate.edu/data/2023/` (`phzm_us_zones_shp_2023.zip`, and the `ak`, `hi`, `pr` equivalents) into git-ignored `tmp/`, simplifies them with `mapshaper`, keeps one property, `zone` (for example `8b`), and writes `static/geo/phz-2023.topojson`, aiming for under 1.5 MB. `NOTICE.md` carries the citation ("PRISM Group, Oregon State University, https://prism.oregonstate.edu, accessed <date>"), states the data is Oregon State University's and is not covered by the repo's GPL-3.0 licence, and that it has been simplified.

- [ ] **Step 6: Build `ZoneMap`.** Render the topology as SVG with `d3-geo` (`geoAlbersUsa`), opened zoomed to roughly 6 degrees around the yard, with a "Show whole country" button. Mark the yard's point; outline the zone from `zoneAt` as the suggestion. Clicking a zone sets `value`. Zones get a colour scale and a label on hover or focus. Under the map show: "Simplified from PRISM Group, Oregon State University data. This is not the official USDA Plant Hardiness Zone Map." The select from Task 7 stays beside the map and stays in sync, for keyboard users. No logos.

- [ ] **Step 7: Extend the e2e test.** On `/setup/yard`, after choosing a place, the zone under the yard's point is pre-selected in the select; clicking a different zone on the map changes the select.

- [ ] **Step 8: Commit** — `git add -A && git commit -m "feat: pick hardiness zone from a map"`

---

### Task 9: Areas and events

**Files:**
- Create: `src/lib/schemas/{areas,events}.ts`, `src/lib/server/services/{areas,events}.ts`, `src/routes/(app)/settings/areas/+page.{svelte,server.ts}`
- Modify: `src/lib/server/db/schema.ts`, `src/lib/server/services/yard.ts`
- Test: `src/lib/server/services/{areas,events}.int.test.ts`

**Interfaces:**
- Produces:

```ts
// areas
export type AreaKind = 'lawn' | 'bed' | 'planting';
export type Area = { id: string; name: string; kind: AreaKind; notes: string; archivedAt: Date | null };
export async function listAreas(ctx: Ctx, opts?: { includeArchived?: boolean }): Promise<Area[]>;
export async function createArea(ctx: Ctx, input: { name: string; kind: AreaKind; notes?: string }): Promise<Area>;
export async function updateArea(ctx: Ctx, id: string, patch: Partial<{ name: string; kind: AreaKind; notes: string }>): Promise<Area>;
export async function archiveArea(ctx: Ctx, id: string): Promise<void>;

// events
export type EventKind = 'last_spring_frost' | 'first_fall_frost' | 'custom';
export type YardEvent = {
  id: string; kind: EventKind; title: string;
  subjectType: 'yard' | 'area'; subjectId: string | null;
  expectedStart: PlainDate; expectedEnd: PlainDate;
  actualStart: PlainDate | null; actualEnd: PlainDate | null;
};
export type EventInput = { title: string; subjectType?: 'yard' | 'area'; subjectId?: string | null; expectedStart: PlainDate; expectedEnd: PlainDate };
export async function createEvent(ctx: Ctx, input: EventInput): Promise<YardEvent>; // kind 'custom'
export async function updateEvent(ctx: Ctx, id: string, patch: Partial<EventInput & { actualStart: PlainDate | null; actualEnd: PlainDate | null }>): Promise<YardEvent>;
export async function confirmEvent(ctx: Ctx, id: string, input: { edge: 'start' | 'end' | 'both'; date?: PlainDate }): Promise<YardEvent>; // date defaults to yardToday
export async function deleteEvent(ctx: Ctx, id: string): Promise<void>;
export async function getEvent(ctx: Ctx, id: string): Promise<YardEvent>;
export async function listEvents(ctx: Ctx, range: { from: PlainDate; to: PlainDate }): Promise<YardEvent[]>; // overlapping the range, by effective dates
export async function ensureYardEvents(ctx: Ctx, year: number): Promise<void>;
```

Tables `area` and `event`. Frost events are unique per `(kind, year)`. Task 10 adds the hook that moves anchored tasks; leave a single call site, `afterEventDatesChanged(ctx, eventId)`, exported from `events.ts` and a no-op for now.

- [ ] **Step 1: Write the failing tests**

```ts
// areas
const a = await createArea(t.ctx(), { name: 'Back lawn', kind: 'lawn' });
await archiveArea(t.ctx(), a.id);
expect(await listAreas(t.ctx())).toEqual([]);
expect((await listAreas(t.ctx(), { includeArchived: true })).length).toBe(1);
await expect(createArea(t.ctx(), { name: '', kind: 'lawn' })).rejects.toMatchObject({ code: 'invalid' });

// events — yard saved with lastSpringFrost '03-20', firstFallFrost '11-10'
await ensureYardEvents(t.ctx(), 2027); await ensureYardEvents(t.ctx(), 2027); // idempotent
const evs = await listEvents(t.ctx(), { from: '2027-01-01', to: '2027-12-31' });
expect(evs.map((e) => [e.kind, e.expectedStart, e.expectedEnd])).toEqual([
  ['last_spring_frost', '2027-03-20', '2027-03-20'], ['first_fall_frost', '2027-11-10', '2027-11-10']]);

test('a Feb 29 frost date lands on Feb 28 in a common year', async () => {
  /* yard lastSpringFrost '02-29'; ensureYardEvents(2027) → '2027-02-28'; (2028) → '2028-02-29' */ });
test('changing the profile moves unconfirmed frost events only', async () => {
  /* confirm 2027 spring frost on 03-25; saveYard lastSpringFrost '03-10' →
     2027 event keeps actualStart 03-25 and expectedStart becomes 03-10; */ });

const bloom = await createEvent(t.ctx(), { title: 'Camellia bloom', expectedStart: '2027-01-10', expectedEnd: '2027-04-10' });
const done = await confirmEvent(t.ctx(), bloom.id, { edge: 'end', date: '2027-04-02' });
expect([done.actualStart, done.actualEnd]).toEqual([null, '2027-04-02']);
await expect(confirmEvent(t.ctx(), bloom.id, { edge: 'end', date: '2027-01-05' }))
  .rejects.toMatchObject({ code: 'invalid' }); // before the (expected) start
await expect(createEvent(t.ctx(), { title: 'x', expectedStart: '2027-05-02', expectedEnd: '2027-05-01' }))
  .rejects.toMatchObject({ code: 'invalid' });
test("'both' sets start and end", async () => {
  /* confirm frost event { edge: 'both', date: '2027-03-25' } → actualStart and actualEnd both '2027-03-25' */ });
test("confirm with no date uses the yard's today", async () => {
  /* ctx now 2027-03-01T03:30:00Z, zone America/New_York, edge 'both' → actualStart '2027-02-28' */ });
```

- [ ] **Step 2: Run** `pnpm test:integration` — Expected: FAIL.

- [ ] **Step 3: Implement.** The start an end is checked against is `actualStart ?? expectedStart`. `saveYard` calls `ensureYardEvents` for the current and next year and updates `expected*` on frost events that have no actual date. `updateEvent` and `confirmEvent` call `afterEventDatesChanged`.

- [ ] **Step 4: Run** — Expected: PASS.

- [ ] **Step 5: Build `/settings/areas`:** list, add, rename, change kind, archive (with a confirm dialog using the destructive button).

- [ ] **Step 6: Commit** — `git add -A && git commit -m "feat: areas and events with confirmation"`

---

### Task 10: Tasks and the log

**Files:**
- Create: `src/lib/tasks/anchor.ts`, `src/lib/schemas/tasks.ts`, `src/lib/server/services/{tasks,log}.ts`
- Modify: `src/lib/server/db/schema.ts`, `src/lib/server/services/events.ts`
- Test: `src/lib/tasks/anchor.test.ts`, `src/lib/server/services/tasks.int.test.ts`

**Interfaces:**
- Consumes: `YardEvent`, `afterEventDatesChanged`.
- Produces:

```ts
// src/lib/tasks/anchor.ts
export type Anchor = { eventId: string; edge: 'start' | 'end'; offsetDays: number; windowDays: number };
export function edgeDate(e: Pick<YardEvent, 'expectedStart' | 'expectedEnd' | 'actualStart' | 'actualEnd'>, edge: 'start' | 'end'): PlainDate;
export function dueWindow(e: Parameters<typeof edgeDate>[0], a: Omit<Anchor, 'eventId'>): { dueStart: PlainDate; dueEnd: PlainDate };

// services/tasks.ts
export type TaskStatus = 'todo' | 'done' | 'skipped';
export type TaskOrigin = 'manual' | 'rule' | 'ai';
export type Task = {
  id: string; title: string; notes: string; areaId: string | null;
  dueStart: PlainDate; dueEnd: PlainDate; status: TaskStatus;
  origin: TaskOrigin; sourceUrl: string | null;
  anchor: Anchor | null; pinned: boolean; completedOn: PlainDate | null;
};
export type TaskInput = { title: string; notes?: string; areaId?: string | null; origin?: TaskOrigin; sourceUrl?: string | null }
  & ({ dueStart: PlainDate; dueEnd: PlainDate } | { anchor: Anchor });
export async function createTask(ctx: Ctx, input: TaskInput): Promise<Task>;
export async function updateTask(ctx: Ctx, id: string, patch: Partial<Pick<Task, 'title' | 'notes' | 'areaId'>>): Promise<Task>;
export async function rescheduleTask(ctx: Ctx, id: string, w: { dueStart: PlainDate; dueEnd: PlainDate }): Promise<Task>;
export async function completeTask(ctx: Ctx, id: string, opts?: { on?: PlainDate; details?: Record<string, unknown> }): Promise<Task>;
export async function skipTask(ctx: Ctx, id: string): Promise<Task>;
export async function reopenTask(ctx: Ctx, id: string): Promise<Task>;
export async function deleteTask(ctx: Ctx, id: string): Promise<void>;
export async function getTask(ctx: Ctx, id: string): Promise<Task>;
export async function listTasks(ctx: Ctx, f?: { status?: TaskStatus; areaId?: string; from?: PlainDate; to?: PlainDate }): Promise<Task[]>;
export async function recomputeAnchoredTasks(ctx: Ctx, eventId: string): Promise<number>; // tasks moved

// services/log.ts
export type LogEntry = { id: string; taskId: string | null; action: 'done' | 'skipped' | 'reopened';
  actorType: Actor['type']; actorId: string | null; actorName: string; occurredOn: PlainDate;
  details: Record<string, unknown>; createdAt: Date };
export async function listLog(ctx: Ctx, f?: { from?: PlainDate; to?: PlainDate; taskId?: string }): Promise<LogEntry[]>;
```

Rule: `dueStart = edgeDate + offsetDays`; `dueEnd = dueStart + windowDays - 1`; `windowDays` defaults to 7 and is at least 1. Only tasks that are `todo` and not `pinned` move.

- [ ] **Step 1: Write the failing pure tests** (`anchor.test.ts`)

```ts
const bloom = { expectedStart: '2027-01-10', expectedEnd: '2027-04-10', actualStart: null, actualEnd: null };
expect(edgeDate(bloom, 'end')).toBe('2027-04-10');
expect(edgeDate({ ...bloom, actualEnd: '2027-04-02' }, 'end')).toBe('2027-04-02');
expect(dueWindow(bloom, { edge: 'end', offsetDays: 0, windowDays: 21 })).toEqual({ dueStart: '2027-04-10', dueEnd: '2027-04-30' });
expect(dueWindow(bloom, { edge: 'start', offsetDays: -14, windowDays: 1 })).toEqual({ dueStart: '2026-12-27', dueEnd: '2026-12-27' });
```

- [ ] **Step 2: Run, implement `anchor.ts`, run again** — `pnpm test:unit` — FAIL then PASS.

- [ ] **Step 3: Write the failing service tests** (`tasks.int.test.ts`)

```ts
const trim = await createTask(t.ctx(), { title: 'Trim the camellia',
  anchor: { eventId: bloom.id, edge: 'end', offsetDays: 0, windowDays: 21 } });
expect([trim.dueStart, trim.dueEnd]).toEqual(['2027-04-10', '2027-04-30']);

test('confirming the event moves the task', async () => {
  await confirmEvent(t.ctx(), bloom.id, { edge: 'end', date: '2027-04-02' });
  expect((await getTask(t.ctx(), trim.id)).dueStart).toBe('2027-04-02');
});
test('a hand-rescheduled task stays put', async () => {
  await rescheduleTask(t.ctx(), trim.id, { dueStart: '2027-04-20', dueEnd: '2027-04-25' });
  await confirmEvent(t.ctx(), bloom.id, { edge: 'end', date: '2027-04-05' });
  const after = await getTask(t.ctx(), trim.id);
  expect([after.dueStart, after.pinned]).toEqual(['2027-04-20', true]);
});
test('done tasks do not move', async () => {
  /* anchored task, completeTask, then confirmEvent on a new date → dueStart unchanged */ });
test('deleting the event keeps the task on its dates, unanchored', async () => {
  /* createTask anchored; deleteEvent; task.anchor === null, dueStart unchanged */ });
test('completing writes a log entry under the actor', async () => {
  const key = { type: 'api_key', id: 'k1', name: 'Home Assistant' } as const;
  const one = await createTask(t.ctx(), { title: 'Mow', dueStart: '2027-03-15', dueEnd: '2027-03-15' });
  const done = await completeTask(t.ctx(key), one.id);
  expect([done.status, done.completedOn]).toEqual(['done', '2027-03-15']);
  expect(await listLog(t.ctx(), { taskId: one.id })).toMatchObject([
    { action: 'done', actorType: 'api_key', actorName: 'Home Assistant', occurredOn: '2027-03-15' }]);
});
test('reopen returns a task to todo and logs it', async () => {
  /* reopenTask → status 'todo', completedOn null; listLog has actions ['done', 'reopened'] */ });
test('bad input is refused', async () => {
  /* dueEnd before dueStart → 'invalid'; unknown anchor eventId → 'not_found';
     archived areaId → 'invalid'; windowDays 0 → 'invalid'; empty title → 'invalid' */ });
test('listTasks filters', async () => {
  /* status 'todo' excludes done; areaId matches only that area;
     from/to returns tasks whose due window overlaps the range, ordered by dueStart */ });
```

- [ ] **Step 4: Run** `pnpm test:integration` — Expected: FAIL.

- [ ] **Step 5: Implement `tasks.ts` and `log.ts`**, make `afterEventDatesChanged` call `recomputeAnchoredTasks`, and make `deleteEvent` null the anchor on its tasks first.

- [ ] **Step 6: Run** — Expected: PASS.

- [ ] **Step 7: Commit** — `git add -A && git commit -m "feat: task engine with event anchoring and log"`

---

### Task 11: This Week

**Files:**
- Create: `src/lib/server/services/week.ts`, `src/lib/components/{TaskRow,TaskForm,EventCard}.svelte`, `src/routes/(app)/week/+page.server.ts`
- Modify: `src/routes/(app)/week/+page.svelte`
- Test: `src/lib/server/services/week.int.test.ts`, `e2e/week.spec.ts`

**Interfaces:**
- Produces:

```ts
export type WeekView = { today: PlainDate; dueNow: Task[]; comingUp: Task[]; recent: Task[]; events: YardEvent[] };
export async function weekView(ctx: Ctx, f?: { areaId?: string }): Promise<WeekView>;
```

Definitions, all against `yardToday`: `dueNow` = `todo` with `dueStart <= today` (overdue included, earliest first); `comingUp` = `todo` with `dueStart` in the next 14 days; `recent` = done or skipped in the last 14 days, newest first; `events` = events whose effective span overlaps today ± 7 days and that still have an unconfirmed edge.

- [ ] **Step 1: Write the failing test**

```ts
// now = 2027-03-01T03:30:00Z, yard zone America/New_York → today '2027-02-28'
// tasks: A due 02-20..02-22 (overdue), B due 02-28, C due 03-01, D due 03-14, E due 03-15, F done on 02-25
const v = await weekView(t.ctx(undefined, new Date('2027-03-01T03:30:00Z')));
expect(v.today).toBe('2027-02-28');
expect(v.dueNow.map((x) => x.title)).toEqual(['A', 'B']);
expect(v.comingUp.map((x) => x.title)).toEqual(['C', 'D']); // 03-14 is day 14; 03-15 is out
expect(v.recent.map((x) => x.title)).toEqual(['F']);
```

- [ ] **Step 2: Run, implement `weekView`, run again** — FAIL then PASS.

- [ ] **Step 3: Build the page.** Side navigation with counts: Due now, Coming up, Done; an area filter where each area shows a colour dot and its name. Each `TaskRow` shows title, area chip, due text ("today", "Saturday", "overdue by 3 days"), an "AI-suggested" or source link when present, a green Done button, and a menu with Skip, Reschedule, Edit and Delete. "Add a task" (yellow) opens `TaskForm`: title, notes, area, then either dates or "after an event" (event, start or end, days after, window). A "Happening around now" section lists `events` as `EventCard`s with Started / Finished (or Happened) buttons. Empty states are written out ("Nothing due. Enjoy the yard.").

- [ ] **Step 4: Write and run** `e2e/week.spec.ts`: add a task due today; it appears under Due now; press Done; it moves to Done and Due now shows the empty state; add an event with a task anchored to its end, press Finished, and the task's due text changes to today. Include an axe scan.

- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat: This Week tool"`

---

### Task 12: Calendar

**Files:**
- Create: `src/lib/calendar/month.ts`, `src/lib/components/MonthGrid.svelte`, `src/lib/components/EventForm.svelte`, `src/routes/(app)/calendar/+page.{svelte,server.ts}`
- Test: `src/lib/calendar/month.test.ts`, `e2e/calendar.spec.ts`

**Interfaces:**
- Produces:

```ts
export function monthMatrix(year: number, month: number): PlainDate[][]; // month 1..12; weeks start Sunday; 4 to 6 rows of 7
export type SpanSegment = { id: string; row: number; startCol: number; endCol: number; lane: number; continuesBefore: boolean; continuesAfter: boolean };
export function layoutSpans(items: Array<{ id: string; start: PlainDate; end: PlainDate }>, matrix: PlainDate[][]): SpanSegment[];
```

- [ ] **Step 1: Write the failing tests**

```ts
const m = monthMatrix(2027, 2); // Feb 2027 starts on a Monday
expect(m[0][0]).toBe('2027-01-31'); expect(m[0][1]).toBe('2027-02-01');
expect(m.at(-1)!.at(-1)).toBe('2027-03-06'); expect(m.length).toBe(5);
expect(monthMatrix(2026, 2).length).toBe(4); // Feb 2026 fits four rows exactly

const segs = layoutSpans([{ id: 'bloom', start: '2027-01-10', end: '2027-04-10' }], m);
expect(segs.length).toBe(5);
expect(segs[0]).toMatchObject({ row: 0, startCol: 0, endCol: 6, continuesBefore: true, continuesAfter: true });
// two overlapping spans in one week get lanes 0 and 1
```

- [ ] **Step 2: Run, implement, run again** — `pnpm test:unit` — FAIL then PASS.

- [ ] **Step 3: Build the page.** `/calendar?month=YYYY-MM` (default: the yard's current month) with previous, next and Today controls. The server load fetches `listTasks` and `listEvents` for the matrix range. `MonthGrid` shows events as bars across days (dashed outline while expected, solid once confirmed) and tasks as chips on their `dueStart`. Clicking a day opens a menu: Add task (reusing `TaskForm` with that date) or Add event (`EventForm`: title, start, end). Clicking an event opens its detail with confirm buttons, edit and delete; clicking a task opens the same actions as `TaskRow`. Below 768px render the month as a day-by-day list instead of a grid. Today is marked by more than colour.

- [ ] **Step 4: Write and run** `e2e/calendar.spec.ts`: the frost events from setup appear in their months; add an event spanning two weeks and see it on both rows; confirm it from its detail and see the outline become solid. Include an axe scan.

- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat: Calendar tool"`

---

### Task 13: Soil temperature and jobs

**Files:**
- Create: `src/lib/server/soil/open-meteo.ts`, `src/lib/server/services/soil.ts`, `src/lib/server/jobs/index.ts`
- Modify: `src/lib/server/db/schema.ts`, `src/hooks.server.ts`, `src/lib/components/shell/TopBar.svelte`, `src/routes/(app)/+layout.server.ts`
- Test: `src/lib/server/soil/open-meteo.test.ts`, `src/lib/server/services/soil.int.test.ts`, `src/lib/server/jobs/jobs.int.test.ts`

**Interfaces:**
- Produces:

```ts
// soil/open-meteo.ts
export type SoilDay = { date: PlainDate; meanC: number; minC: number; maxC: number };
export async function fetchSoilDays(q: { latitude: number; longitude: number; timeZone: string; today: PlainDate }, fetchFn?: typeof fetch): Promise<SoilDay[]>;

// services/soil.ts
export const SOIL_DEPTH_CM = 6;
export async function refreshSoil(ctx: Ctx, fetchFn?: typeof fetch): Promise<number>; // days stored
export async function latestSoil(ctx: Ctx): Promise<SoilDay | null>;
export async function listSoil(ctx: Ctx, range: { from: PlainDate; to: PlainDate }): Promise<SoilDay[]>;

// jobs/index.ts
export async function startJobs(db: Db): Promise<{ stop(): Promise<void> }>;
export async function runDaily(ctx: Ctx, fetchFn?: typeof fetch): Promise<void>; // ensureYardEvents(this year, next year) then refreshSoil
```

Table `soil_reading`: primary key `(date, depth_cm, source)`, `mean_c`, `min_c`, `max_c`, `fetched_at`.

- [ ] **Step 1: Write the failing client tests** with a stub fetch

```ts
// requests https://api.open-meteo.com/v1/forecast with hourly=soil_temperature_6cm,
// past_days=7, forecast_days=1, timezone=<yard zone>, and no temperature_unit (Celsius)
// groups hourly values by local date; returns only days before `today`
// a day whose values are all null is left out; nulls inside a day are ignored
expect(days).toEqual([{ date: '2027-03-13', meanC: 12.5, minC: 10, maxC: 15 }, /* … */]);
// non-200, network error or 10 s timeout → AppError code 'unavailable'
```

- [ ] **Step 2: Run, implement `fetchSoilDays`, run again** — FAIL then PASS.

- [ ] **Step 3: Write the failing service and job tests**

```ts
expect(await latestSoil(t.ctx())).toBeNull();
expect(await refreshSoil(t.ctx(), stubOk)).toBe(7);
expect(await refreshSoil(t.ctx(), stubOk)).toBe(7); // upsert, still 7 rows
expect((await latestSoil(t.ctx()))?.date).toBe('2027-03-14');
test('an outage keeps the last reading', async () => {
  await expect(refreshSoil(t.ctx(), stubDown)).rejects.toMatchObject({ code: 'unavailable' });
  expect((await latestSoil(t.ctx()))?.date).toBe('2027-03-14');
});
test('no yard yet: refresh stores nothing and does not throw', async () => {
  /* fresh db, no yard → refreshSoil resolves 0 and the stub fetch was never called */ });
test('runDaily creates next year\'s frost events even when soil fetch fails', async () => {
  await runDaily(t.ctx({ type: 'system' }, new Date('2027-12-31T15:00:00Z')), stubDown);
  expect((await listEvents(t.ctx(), { from: '2028-01-01', to: '2028-12-31' })).length).toBe(2);
});
```

- [ ] **Step 4: Run, implement, run again** — `pnpm test:integration` — FAIL then PASS. `runDaily` catches and logs the soil error after the events step.

- [ ] **Step 5: Start jobs.** `startJobs` starts pg-boss on the same database, schedules `daily` at 05:15 UTC, and runs `runDaily` with a system actor (retry limit 3). `init` in `hooks.server.ts` calls it once after `migrate`, and also runs `runDaily` once in the background so a new install has readings without waiting. A failure to start jobs is logged and does not stop the app.

- [ ] **Step 6: Show it.** The `(app)` layout load adds `latestSoil`. `TopBar` shows "Soil 58°F" via `formatTemperature`, with the reading's date in a tooltip and as visible text when it is older than two days ("Soil 58°F · Mar 12"); nothing when there is no reading. Add a footer link in Settings → Yard: "Weather data by Open-Meteo.com" to `https://open-meteo.com/`.

- [ ] **Step 7: Commit** — `git add -A && git commit -m "feat: daily soil temperature and background jobs"`

---

### Task 14: Data files

**Files:**
- Create: `src/lib/server/catalog/{kinds,files}.ts`, `src/lib/server/services/catalog.ts`, `scripts/validate-data.ts`, `data/.gitkeep`, `data/README.md`, `src/lib/server/testing/fixtures/data/**`
- Modify: `src/lib/server/db/schema.ts`, `src/hooks.server.ts`, `package.json`
- Test: `src/lib/server/catalog/files.test.ts`, `src/lib/server/services/catalog.int.test.ts`

**Interfaces:**
- Produces:

```ts
// catalog/kinds.ts
export const baseEntry = z.object({
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/), name: z.string().min(1),
  sources: z.array(z.object({ title: z.string().min(1), url: z.url() })).min(1),
  zones: z.array(z.string()).optional(), art: z.string().optional() });
export type KindRegistry = Record<string, z.ZodType>; // each schema extends baseEntry
export const kinds: KindRegistry; // {} in the foundation

// catalog/files.ts
export type FileProblem = { file: string; message: string };
export async function readDataDir(dir: string, registry: KindRegistry): Promise<{ entries: Array<{ kind: string; slug: string; data: Record<string, unknown> }>; problems: FileProblem[] }>;

// services/catalog.ts
export type ResolvedEntry = { kind: string; slug: string; origin: 'bundled' | 'user'; retired: boolean;
  data: Record<string, unknown>; overriddenFields: string[]; flaggedFields: string[] };
export async function loadCatalog(db: Db, opts: { dir: string; registry: KindRegistry }): Promise<{ loaded: number; retired: number; flagged: number; problems: FileProblem[] }>;
export async function getEntry(ctx: Ctx, kind: string, slug: string): Promise<ResolvedEntry | null>;
export async function listEntries(ctx: Ctx, kind: string, opts?: { includeRetired?: boolean }): Promise<ResolvedEntry[]>;
export async function createUserEntry(ctx: Ctx, kind: string, data: Record<string, unknown>, registry?: KindRegistry): Promise<ResolvedEntry>;
export async function setOverride(ctx: Ctx, kind: string, slug: string, field: string, value: unknown, registry?: KindRegistry): Promise<ResolvedEntry>;
export async function clearOverride(ctx: Ctx, kind: string, slug: string, field: string): Promise<ResolvedEntry>;
```

Layout: `data/<kind>/<slug>.yaml`, where the file name must equal the entry's `slug`. Tables: `catalog_entry` (`kind`, `slug`, `origin`, `data` jsonb, `content_hash`, `retired_at`) and `catalog_override` (`kind`, `slug`, `field`, `value` jsonb, `base_hash`, `flagged_at`). An override is per top-level field. Tests register a kind `sample` whose schema adds `rate: z.number()` and `notes: z.string().optional()`.

- [ ] **Step 1: Write the failing file tests** against fixture directories

```ts
// good/: sample/alpha.yaml, sample/beta.yaml → 2 entries, 0 problems
// bad/: unknown kind folder; slug not matching file name; missing sources; unparsable YAML
//   → 0 entries from the bad files, one problem each naming the file
// an empty or missing directory → { entries: [], problems: [] }
```

- [ ] **Step 2: Run, implement `readDataDir`** (with the `yaml` package)**, run again** — FAIL then PASS.

- [ ] **Step 3: Write the failing service tests**

```ts
await loadCatalog(t.db, { dir: v1, registry }); // alpha.rate = 10, alpha.name = 'Alpha'
await setOverride(t.ctx(), 'sample', 'alpha', 'rate', 12, registry);

test('untouched fields follow the bundled data; overridden ones stay', async () => {
  const r = await loadCatalog(t.db, { dir: v2, registry }); // alpha.rate = 11, alpha.name = 'Alpha two'
  const e = await getEntry(t.ctx(), 'sample', 'alpha');
  expect(e?.data).toMatchObject({ rate: 12, name: 'Alpha two' });
  expect(e?.flaggedFields).toEqual(['rate']); expect(r.flagged).toBe(1);
});
test('clearing an override returns to the bundled value', async () => { /* rate → 11, flaggedFields [] */ });
test('a removed entry is retired, not deleted, and comes back if restored', async () => {
  /* v3 drops beta → getEntry(...beta).retired === true; listEntries excludes it; loading v2 again un-retires */ });
test('an override that breaks the schema is invalid', async () => { /* rate: 'lots' → code 'invalid' */ });
test('user entries survive a load and cannot reuse a bundled slug', async () => { /* conflict */ });
test('a bad file is reported and skipped; the rest still load', async () => {
  const r = await loadCatalog(t.db, { dir: mixed, registry });
  expect(r.problems.length).toBe(1); expect(r.loaded).toBeGreaterThan(0);
});
```

- [ ] **Step 4: Run, implement, run again** — FAIL then PASS. `base_hash` is the hash of the bundled field's value when the override was made; `loadCatalog` sets `flagged_at` when the bundled value's hash differs.

- [ ] **Step 5: Wire it up.** `init` calls `loadCatalog` with `data/` and logs each problem without throwing. `scripts/validate-data.ts` prints each problem as `file: message` and exits 1 if there are any; `pnpm data:validate` runs it. `data/README.md` explains the layout, the base fields, and the rule that entries are written in your own words with a source link.

- [ ] **Step 6: Verify** — `pnpm data:validate` — Expected: exit 0 with `data/` empty.

- [ ] **Step 7: Commit** — `git add -A && git commit -m "feat: data-file loader with per-field overrides"`

---

### Task 15: API keys and the API

**Files:**
- Create: `src/lib/server/services/apiKeys.ts`, `src/lib/server/api/{respond,openapi}.ts`, `src/routes/(app)/settings/api-keys/+page.{svelte,server.ts}`, and under `src/routes/api/v1/`: `yard`, `areas`, `areas/[id]`, `events`, `events/[id]`, `events/[id]/confirm`, `tasks`, `tasks/[id]`, `tasks/[id]/{done,skip,reopen,reschedule}`, `log`, `soil-readings`, `openapi.json` (each a `+server.ts`)
- Modify: `src/lib/server/auth/auth.ts`, `src/hooks.server.ts`
- Test: `src/lib/server/services/apiKeys.int.test.ts`, `src/lib/server/api/openapi.test.ts`, `e2e/api.spec.ts`

**Interfaces:**
- Produces:

```ts
// services/apiKeys.ts — all owner only except actorFromApiKey
export async function createApiKey(ctx: Ctx, input: { name: string }): Promise<{ id: string; name: string; key: string }>;
export async function listApiKeys(ctx: Ctx): Promise<Array<{ id: string; name: string; createdAt: Date; lastUsedAt: Date | null }>>;
export async function revokeApiKey(ctx: Ctx, id: string): Promise<void>;
export async function actorFromApiKey(db: Db, rawKey: string): Promise<Extract<Actor, { type: 'api_key' }> | null>;

// api/respond.ts
export function ok(data: unknown, status?: number): Response; // { data }
export function fail(err: unknown): Response; // { error: { code, message, fields? } }
// status map: invalid 422, not_found 404, forbidden 403, conflict 409, unauthorized 401, unavailable 503, anything else 500
```

Routes (all JSON, all need `Authorization: Bearer <key>` except `openapi.json`):

| Method and path | Service call |
|---|---|
| `GET` / `PUT /api/v1/yard` | `getYard` / `saveYard` |
| `GET` / `POST /api/v1/areas`; `GET` / `PATCH` / `DELETE /api/v1/areas/{id}` | areas (`DELETE` archives) |
| `GET` (`from`, `to`) / `POST /api/v1/events`; `GET` / `PATCH` / `DELETE /api/v1/events/{id}` | events |
| `POST /api/v1/events/{id}/confirm` | `confirmEvent` |
| `GET` (`status`, `areaId`, `from`, `to`) / `POST /api/v1/tasks`; `GET` / `PATCH` / `DELETE /api/v1/tasks/{id}` | tasks |
| `POST /api/v1/tasks/{id}/done`, `/skip`, `/reopen`, `/reschedule` | task actions |
| `GET /api/v1/log` (`from`, `to`, `taskId`) | `listLog` |
| `GET /api/v1/soil-readings` (`from`, `to`) | `listSoil`; temperatures in °C, stated in the schema |
| `GET /api/v1/openapi.json` | the OpenAPI 3.1 document |

- [ ] **Step 1: Write the failing key tests**

```ts
const k = await createApiKey(t.ctx(), { name: 'Home Assistant' });
expect(await actorFromApiKey(t.db, k.key)).toEqual({ type: 'api_key', id: k.id, name: 'Home Assistant' });
expect(await actorFromApiKey(t.db, 'nonsense')).toBeNull();
await revokeApiKey(t.ctx(), k.id);
expect(await actorFromApiKey(t.db, k.key)).toBeNull();
test('members and keys cannot manage keys', async () => { /* ctx(member), ctx(apiKeyActor) → 'forbidden' */ });
test('the key value is not stored or listed', async () => { /* listApiKeys rows have no key field */ });
```

- [ ] **Step 2: Run, implement, run again.** Add the `apiKey()` plugin from `@better-auth/api-key` to `auth.ts` and regenerate the schema; keys are created for the owner's user id with the given name. Leave session-from-key behaviour off. FAIL then PASS.

- [ ] **Step 3: Authenticate the API in `hooks.server.ts`.** For `/api/v1/*` other than `openapi.json`: read the bearer key, resolve the actor with `actorFromApiKey`, set `locals.actor`, and otherwise return `fail(new AppError('unauthorized', …))`. Session cookies are not accepted on `/api/v1`. A request carrying only an API key to any `(app)` route is treated as signed out.

- [ ] **Step 4: Write the failing API tests** (`e2e/api.spec.ts`, using Playwright's `request`)

```ts
test('no key, a bad key and a revoked key all get 401', async ({ request }) => {
  /* GET /api/v1/tasks with each → 401 and body { error: { code: 'unauthorized' } } */ });
test('create, list and complete a task', async ({ request }) => {
  const made = await request.post('/api/v1/tasks', { headers, data: { title: 'Mow', dueStart: today, dueEnd: today } });
  expect(made.status()).toBe(201);
  const { data } = await made.json();
  expect((await request.post(`/api/v1/tasks/${data.id}/done`, { headers })).status()).toBe(200);
  const log = await (await request.get(`/api/v1/log?taskId=${data.id}`, { headers })).json();
  expect(log.data[0]).toMatchObject({ action: 'done', actorType: 'api_key', actorName: 'e2e key' });
});
test('validation errors are 422 with field messages', async () => { /* POST /tasks {} */ });
test('unknown ids are 404', async () => { /* GET /api/v1/tasks/<random uuid> → 404, code 'not_found' */ });
test('confirming an event over the API moves its anchored task', async () => {
  /* POST event, POST task anchored to its end, POST /events/{id}/confirm { edge: 'end', date } →
     GET the task: dueStart equals that date */ });
test('a key cannot reach administration', async ({ request }) => {
  for (const path of ['/settings/accounts', '/settings/api-keys'])
  {
    const res = await request.get(path, { headers, maxRedirects: 0 });
    expect([302, 303]).toContain(res.status());
    expect(res.headers()['location']).toMatch(/\/login/);
  }
  expect((await request.get('/api/v1/accounts', { headers })).status()).toBe(404);
});
```

- [ ] **Step 5: Run, implement the routes, run again.** Each handler parses with the shared Zod schema, builds `ctx` from `locals.actor`, calls one service function and returns `ok(...)`, with `fail(e)` in a catch. FAIL then PASS.

- [ ] **Step 6: Publish the description.** `openapi.ts` builds an OpenAPI 3.1 document from the shared Zod schemas (`z.toJSONSchema`) with a bearer security scheme. Test in `openapi.test.ts`: every `+server.ts` under `src/routes/api/v1/` (found by globbing) has a matching path and method in the document, and the document names no account, invite or key paths.

- [ ] **Step 7: Build `/settings/api-keys`** (owner only): list keys with last-used date, create one (the key is shown once, with a copy button and a note that it won't be shown again), revoke with a confirm dialog.

- [ ] **Step 8: Commit** — `git add -A && git commit -m "feat: API keys and v1 API with OpenAPI description"`

---

### Task 16: Docker and self-hosting

**Files:**
- Create: `Dockerfile`, `.dockerignore`, `compose.yaml`
- Modify: `.env.example`, `README.md`, `package.json` (build the CLI to `build/cli.js`)

**Interfaces:**
- Produces: image entrypoint `node build`; `docker compose exec app node build/cli.js reset-password <email>`.

- [ ] **Step 1: Write the Dockerfile.** Multi-stage on the Node 26 slim image: install with pnpm, build the app and the CLI, then a runtime stage with production dependencies, `build/`, `drizzle/`, `data/` and `static/`, running as a non-root user, with a `HEALTHCHECK` on `/healthz`.

- [ ] **Step 2: Write `compose.yaml`.** Service `db`: the current stable Postgres image pinned to its major version, a named volume, `pg_isready` health check. Service `app`: builds from `.`, `depends_on` `db` healthy, port `3000`, environment from `.env`. `.env.example` documents `ORIGIN`, `PORT`, `POSTGRES_PASSWORD`, `DATABASE_URL`, `BETTER_AUTH_SECRET` (with the command to generate one).

- [ ] **Step 3: Verify from a clean state**

```bash
cp .env.example .env   # then set POSTGRES_PASSWORD and BETTER_AUTH_SECRET
docker compose up -d --build --wait
curl -fsS http://localhost:3000/healthz
```

Expected: `{"ok":true}`. Open `http://localhost:3000`, complete setup, then run `docker compose exec app node build/cli.js reset-password <that email>` and sign in with the printed password. Run `docker compose down` (the volume stays) and `up` again: the account is still there.

- [ ] **Step 4: Document.** README "Self-hosting": requirements, the three commands above, putting it behind HTTPS with a reverse proxy and setting `ORIGIN`, upgrading (`git pull`, `docker compose up -d --build`), backup and restore with `pg_dump` / `psql`, and resetting a password.

- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat: Dockerfile and compose for self-hosting"`

---

### Task 17: CI and releases

**Files:**
- Create: `.github/workflows/ci.yml`, `.github/workflows/release.yml`

- [ ] **Step 1: Write `ci.yml`** for pull requests and pushes to `main`: a Postgres service container; Node 26 and pnpm with caching; then `pnpm check`, `pnpm lint`, `pnpm data:validate`, `pnpm test:unit`, `pnpm test:integration`, `pnpm build`, `pnpm test:e2e` (upload the Playwright report on failure), and `docker build .`.

- [ ] **Step 2: Write `release.yml`** for tags `v*`: QEMU and Buildx; build `linux/amd64` and `linux/arm64`; push `ghcr.io/matthewfurr/home-turf` tagged with the version and `latest`; `packages: write` permission only.

- [ ] **Step 3: Verify.** Push the branch and open a pull request: the CI run is green. Do not push a tag; say in the pull request that the release workflow is untested until the first tag.

- [ ] **Step 4: Commit** — `git add .github && git commit -m "ci: test on pull requests and publish images on tags"`

---

### Task 18: Acceptance run

**Files:**
- Create: `e2e/acceptance.spec.ts`
- Modify: `README.md`

- [ ] **Step 1: Write the acceptance test** following section 8 of the spec, in one flow on a fresh database: create the owner; set up the yard (stubbed place search, zone from the map, two frost dates); create an invite and accept it in a second context; as the member add an area, an event and a task anchored to it; see the task in This Week and the event in Calendar; confirm the event and see the task move; mark the task done and see it under Done; create an API key as the owner and, with it, list the same task, read `/api/v1/soil-readings`, and read the log entry.

- [ ] **Step 2: Run** `pnpm test:e2e` — Expected: PASS, along with every earlier spec.

- [ ] **Step 3: Walk the quality bar by hand** at 1280px and 375px: tab through every screen with visible focus; no text under 12px; tap targets at least 44px on the phone width; nothing that relies on colour alone. Fix what fails.

- [ ] **Step 4: Update the README** opening: what Home Turf does today, a screenshot, and links to Self-hosting and Developing. Remove the "nothing to run yet" line.

- [ ] **Step 5: Owner checkpoint.** Show the owner the running app and the README. Then commit: `git add -A && git commit -m "test: foundation acceptance run"`.

---

## Notes for the executor

- Work on a branch named `foundation`, not on `main`.
- Only the three tool icons are drawn in the foundation. Drawings for plants, crops and products arrive with the modules that use them.

- Tasks 5 to 15 each touch `schema.ts`; after changing it run `pnpm db:generate` and commit the generated migration with the task.
- Close each task's GitHub issue (from Task 2) in its commit message: `Closes #<n>`.
- Where this plan names a library call (Better Auth, pg-boss, shadcn-svelte, d3-geo), check the library's current docs for the exact option names before writing it. The behaviour is fixed by the tests; the spelling is the library's.

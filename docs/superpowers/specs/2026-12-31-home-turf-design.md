# Home Turf: product shape and foundation design

Date: 2026-12-31
Status: approved by the owner on 2026-12-31

This document covers two things: the shape of the whole product, and a
buildable design for the first project (the foundation). Each later project
gets its own short design when we reach it; section 9 records what has
already been decided for them so it isn't lost.

Items marked **(call)** were decided by the writer, not the owner. They are
sensible defaults and can be overruled.

## 1. Intent

Home Turf is a self-hosted web app for looking after a home yard: square foot
garden beds, the lawn, and landscape plants and trees.

It exists because yard care knowledge is scattered. Today the owner keeps it
in their head and looks things up on Clemson's Home & Garden Information
Center (hgic.clemson.edu). The app should be the one place that knows what is
in the yard and says what needs doing and when.

It is built for the owner's own yard in South Carolina first, and for other
self-hosters second. It is developed in public under GPL-3.0 at
github.com/matthewfurr/home-turf.

## 2. Goals, non-goals, anti-goals

**Goals**

- One dated task list fed by every part of the yard, visible as "this week"
  and as a calendar.
- Timing that follows the yard, not a fixed date: tasks can hang off events
  such as last frost, a plant finishing its bloom, or soil reaching a
  temperature.
- Care knowledge kept as plain data files in the repo that anyone can extend
  by pull request, each entry citing its source.
- Runs for a self-hoster with `docker compose up` and no paid services.
- Everything Home Turf tracks reachable through a documented API, so Home
  Assistant and scripts can use it: tasks, events, areas, the log and
  readings from the start, then the lawn, the garden beds, and plants and
  trees as each module is built. Only managing accounts and the install
  stays in the interface.

**Non-goals (for now)**

- A native iOS or Android app.
- A hosted, multi-tenant service. One install serves one household.
- Regions outside the US. The data is organised by USDA zone so others can be
  added later.
- Dark mode, translations, and draggable or stacked windows.

**Anti-goals** (these would make it a failure even if it works)

- Nagging. Reminders are few and grouped.
- Advice that over-applies a product or contradicts its label.
- Needing AI, Home Assistant or any external account to do its basic job.
- Depending on the user opening the app. If nobody confirms an event, tasks
  still fall due on the expected date.
- Losing a user's edits when the bundled data is updated.
- Copying text from Clemson or any other source. Entries state facts in our
  own words and link to the source.

## 3. Constraints set by the owner

- Nix devenv and direnv, so entering the folder loads tooling and commands.
- Dockerfile and Docker Compose for self-hosting.
- SvelteKit, shadcn-svelte, Postgres. Authentication must not be hand-rolled.
- Feature and epic tracking in GitHub.
- A Home Assistant integration must be possible.
- Notifications must not require a native app.

## 4. Product shape

One app with a shared core and tool modules. Every module produces tasks for
the same task list.

| # | Project | Contents |
|---|---|---|
| 1 | **Foundation** | Dev environment, Docker, app shell and look, logins, yard profile, task engine, This Week and Calendar tools, data-file loader, API, GitHub tracking. Designed in sections 6 to 8. |
| 2 | **Lawn** | Lawn areas, grass types, product list, season plans, rate calculator. |
| 3 | **Plants and trees** | Plants you own, care tasks anchored to bloom and season. |
| 4 | **Beds** | Square foot bed planner and planting dates. |
| 5 | **Reminders** | Weekly email summary, phone notifications, calendar feed. |
| 6 | **AI helper** | Ask about a plant, accept suggested tasks. |
| 7 | **Home Assistant** | Integration built on the API and calendar feed. |

The owner chose this order: foundation, lawn, plants, beds. Lawn is first
because it is the smallest module, it exercises the calendar and calculators
end to end, and pre-emergent season in South Carolina starts in late winter.

The owner also decided that the foundation is finished in full before Lawn
starts, whatever the season. There is no deadline. The foundation is not to
be cut down or split to get Lawn out sooner, and missing this year's
pre-emergent window is acceptable.

## 5. Approaches considered

**Framework.** SvelteKit or Astro. Astro is built for content sites; this is
a logged-in app with forms, calendars and drag-and-drop. *Picked: SvelteKit.*

**Backend.**

| Option | Trade-off |
|---|---|
| **A. SvelteKit + Postgres** | All rules (plans, nitrogen limits, anchored tasks, reminders) live in one tested TypeScript codebase. We write logins and the API using libraries. |
| B. SvelteKit + PocketBase | Logins, API and admin screen come free. Still pre-1.0, and the rules would be split between SvelteKit and PocketBase's own scripting. |
| C. SvelteKit + SQLite | Simplest to self-host. Not one of the owner's two named options. |

*Picked by the owner: A.* The app's value is in its rules, and those are
easier to test and trust in one place.

**Components.**

| Option | Trade-off |
|---|---|
| **shadcn-svelte** | Finished, accessible components copied into the repo and restyled by us. More code to own. |
| daisyUI | Fast to look decent; complex widgets we would build ourselves. |
| UI SDK (vercel-labs/ui) | Behaviours only, in beta. Most design work. |

*Picked by the owner: shadcn-svelte.* UI SDK will be looked at again for the
bed planner's drag-and-drop.

**Authentication.** Better Auth, Auth.js, Lucia, or an external identity
server. Auth.js now sits under the Better Auth project; Lucia is reported
deprecated; an identity server is too much to require. *Picked: Better Auth.*

**Where care knowledge comes from.** Curated data files, an external plant
database, or AI-generated schedules. *Picked by the owner: curated data
files, plus optional AI assistance* that works from those files.

**Look.** Three directions were mocked up (Almanac, Workbench, Fresh). The
owner then pointed to PostHog's site and asked for something much closer to
it. *Picked by the owner: a desktop-style look*, described in section 7.

## 6. Foundation: how it is built

### 6.1 Stack

| Layer | Choice |
|---|---|
| App | SvelteKit 3 with Svelte 5, TypeScript, Node adapter |
| Styling | Tailwind 4, shadcn-svelte components restyled to the Home Turf look |
| Database | Postgres, accessed through Drizzle with SQL migrations in the repo |
| Auth | Better Auth with its Drizzle adapter and API key add-on |
| Background jobs | pg-boss, using the same Postgres **(call)** |
| Validation | Zod |
| Tests | Vitest for logic, Playwright for end-to-end |

Versions seen on the registry on 2026-12-31, as a starting point: SvelteKit
3.7, Svelte 5.64, Tailwind 4.3, shadcn-svelte 1.8, Better Auth 1.7, Drizzle
0.45, pg-boss 12.44, Vitest 5.1, Playwright 1.66. The builder pins whatever
is current and stable when scaffolding.

### 6.2 Code layout rule

All business logic lives in server-side service modules. Pages and API routes
are thin callers of those services. This is what keeps the API and the
interface in step, and it is the part most worth protecting in review.

### 6.3 Dev environment

- `devenv.nix` provides Node, pnpm, a local Postgres service, and named
  scripts for the common jobs: run the app, run tests, lint, migrate the
  database, validate data files.
- `.envrc` contains `use devenv`, so direnv loads everything on `cd`.
- `devenv up` starts Postgres and the dev server together.
- Formatting and lint checks run as git hooks through devenv.

The owner's machine has nix 2.35, devenv 2.4, direnv 2.38, Docker 29 and
Node 26. pnpm is not installed globally and does not need to be.

### 6.4 Self-hosting

- A multi-stage `Dockerfile` producing a small Node image.
- `compose.yaml` with two services, the app and Postgres, with a named volume
  and health checks, plus `.env.example`.
- The app runs database migrations and loads data files on start.
- Web requests and background jobs run in one process **(call)**, so there is
  one app container to run.
- GitHub Actions builds and tests every pull request, and publishes a
  multi-architecture image (amd64 and arm64) to GitHub's container registry
  on tagged releases **(call)**.
- The README documents setup, upgrade, and backup with `pg_dump`.

### 6.5 Accounts

- **First run:** a setup screen creates the owner account, then open sign-up
  closes.
- **Household members:** the owner creates an invite link that expires; the
  invited person sets their own password.
- **Roles:** owner and member. Members can do everything except manage
  accounts, API keys and install settings **(call)**.
- **Password reset:** in the foundation, the owner runs a command on the
  server. Reset by email arrives with the Reminders project, when mail is
  configured **(call)**.
- **API keys:** the owner creates and revokes named keys for the API.
- **Later, not scheduled:** single sign-on through a self-hoster's own
  identity provider, and passkeys.

### 6.6 Yard profile

One per install: a name, location (place name with latitude and longitude),
time zone, USDA hardiness zone, average last spring frost date and average
first fall frost date.

- Location is found by place search using Open-Meteo's free geocoding.
- The hardiness zone is picked from a zone map on the setup screen, centred
  on the yard's location. The owner asked for this.
- The two frost dates are picked from a calendar. The owner asked for this.
- Before bundling zone map data, the builder checks that its terms allow
  redistribution in a GPL-3.0 repo. If they don't, the builder comes back to
  the owner and does not quietly swap the map for a typed field.
- Units shown are US customary: square feet, pounds, ounces, gallons,
  Fahrenheit. The owner accepts this as long as other units are easy to add
  later. So each kind of quantity is stored in one fixed unit and converted
  for display in a single units module, and no screen or rule formats units
  itself. Adding metric is then a setting plus changes to that one module.
- Due dates are calendar dates in the yard's time zone, with no time of day.

### 6.7 Areas

A named place in the yard, such as "Back lawn" or "Front bed", with a kind
(lawn, bed or planting) and notes. The foundation stores and lists them;
modules attach their own detail later.

### 6.8 The task engine

This is the core of the app. Three records:

**Event.** Something that happens in the yard and that tasks can hang off.
An event is a span of days **(call)**, because the owner's example is a
camellia's bloom: expected from January to April, with trimming due after it
ends.

- It has a kind, an optional subject (the yard, an area, later a plant), an
  expected start and end date, and an actual start and end date that are
  empty until confirmed. A one-day event has the same start and end.
- The foundation creates two one-day yard events each year from the profile:
  last spring frost and first fall frost.
- Users can add their own events.
- Confirming is one tap, for today or a chosen date: "started" or "finished"
  for a span, "happened" for a one-day event. Each sets the matching actual
  date.

**Task.** One thing to do.

- Title, notes, optional area, a due window (start and end date), and a
  status: to do, done or skipped.
- Where it came from: added by hand, generated by a module's rule, or
  suggested by AI. Rule and AI tasks carry a source link.
- Optionally anchored to the start or the end of an event, with an offset in
  days. An anchored task's due window is worked out from that edge's actual
  date if it has been confirmed, and its expected date if not.
- When an event's date changes, its anchored tasks move with it, unless the
  user has rescheduled a task by hand. A hand-rescheduled task stays put.

**Log entry.** A record that something was done: which task, who, when, and
free-form details. Marking a task done writes one. Modules add structured
details later, such as product and amount applied.

In the foundation, tasks are created by hand (one-off, or anchored to an
event). The lawn, plants and beds modules will generate them.

### 6.9 Tools in the foundation

- **This Week:** tasks due now, coming up, and recently done, filterable by
  area. Mark done, skip or reschedule from the list.
- **Calendar:** month view of tasks and events, including expected events
  shown as spans. Add a task or event from a day.
- **Settings:** yard profile, accounts and invites, API keys.

### 6.10 Soil temperature

A daily job fetches soil temperature for the yard's location from Open-Meteo
(free for non-commercial use, no key; an attribution link is shown) and
stores the readings. The top bar shows the latest value.

Agromonitoring, which the owner already uses, is an optional second source
that needs the user's own key. It is added in the Lawn project, where the
readings first drive task timing.

### 6.11 Data files

- Reference data lives under `data/` in the repo as YAML, one file per entry,
  grouped by kind (grass types, products, plants, crops).
- Each kind has a Zod schema. A script validates every file; CI runs it on
  every pull request.
- Every entry has a stable slug, a list of sources (title and link), and
  where relevant the zones it applies to.
- On start the app loads the files into one catalog table, keyed by kind and
  slug **(call)**. Entries a user creates are stored in the same table,
  marked as theirs.
- A user's changes to a bundled entry are stored per field, beside the entry
  **(call)**. Fields the user hasn't touched keep following the bundled
  data, so corrections still reach them. If a release changes a field the
  user has overridden, the user's value stays and the entry is flagged so
  they can review the new bundled value.
- Slugs never change. An entry removed from the bundled data is kept and
  marked retired, so records that point at it still work.
- An entry can name a drawing; if it doesn't, the drawing for its category
  is used.

The foundation builds the loader, validation and override mechanism, proved
with a test-only kind. It has no catalog screen and no catalog API. The lawn
project adds the first real kinds and the screens to browse and edit them.

### 6.12 API

- JSON over HTTP under `/api/v1`, authenticated with an API key.
- Covers everything the app tracks. In the foundation that is the yard
  profile, areas, events, tasks, log entries and soil readings.
- Each later module (lawn, garden beds, plants and trees) adds its own data
  to the API as part of that module's project. A module is not done until
  its data is in the API.
- The only thing left out is administration: accounts, invites and API keys.
  Those are done in the interface only **(call)**.
- A key is its own named actor **(call)**. It can read and change everything
  the app tracks but cannot do administration, and anything done with it is
  logged under the key's name. A leaked key cannot create accounts, invites
  or other keys.
- An OpenAPI description is published with the app.
- The interface itself calls the services directly and does not go through
  the HTTP API.

### 6.13 Tracking the work

- GitHub Issues for all work, on one GitHub Projects board.
- One milestone per project in section 4. Each milestone has a tracking
  issue with sub-issues, which serves as the epic.
- Labels for area and type. Issue templates for bugs, features, and "add or
  correct a data entry".
- A pull request template and a short CONTRIBUTING file.

## 7. Foundation: how it looks

The agreed direction is saved as a sketch at
`docs/superpowers/specs/assets/2026-12-31-desktop-direction.html`. It shows
intent, not final styling. The owner's requested refinements are listed in
7.5 and take priority over the sketch.

### 7.1 Shell

- **Desktop metaphor.** A top bar, a launcher of tool icons down the left,
  and the open tool shown as a window on a lawn background.
- **Top bar:** logo, today's date, zone, latest soil temperature, account
  menu.
- **Launcher:** one icon and label per tool. Only tools that exist are shown
  **(call)**; in the foundation that is This Week, Calendar and Settings.
- **One tool at a time.** Each tool is a page with its own address. Windows
  are not draggable **(call)**.
- **Phone:** the launcher becomes a home screen grid of icons; a tool opens
  full screen with a way back.
- The app ships a web app manifest and icons so it can be added to a phone's
  home screen. Notifications come with the Reminders project.

### 7.2 Buttons

The owner specifically likes PostHog's buttons. Ours have a solid lower edge
that presses down on click and lifts slightly on hover.

- Yellow for the main action on a screen.
- Green for "done".
- White for everything else.
- A destructive variant for delete and revoke **(call)**.

### 7.3 Drawings

Thick dark outlines with flat colour, in a sticker-like style, for tool
icons and for plants, crops and products. All artwork is original to Home
Turf; nothing is taken from PostHog.

To start, one drawing per category (shrub, tree, vegetable, fertilizer bag
and so on), with individual drawings added over time **(call)**.

### 7.4 Lawn background

A mown lawn behind the windows, with a grass texture and a subtle mowing
pattern. Patterns include straight stripes, diagonal stripes, checkerboard
and diamonds.

The pattern changes on its own. There is no setting to choose one: the owner
was clear that a picker was not asked for and is not wanted. It changes once
a day **(call)**.

### 7.5 Refinements the owner asked for

- Tone down the off-white: panels should be near-white with only a hint of
  warmth, with tan kept for small accents.
- More detail in icons and drawings than the sketch has: shading, highlights
  and finer features, in the same outlined style.
- The lawn background should have real grass texture, not flat stripes, and
  should vary in pattern as in 7.4.

### 7.6 Quality bar

Text contrast meets WCAG AA. Everything works by keyboard with visible focus.
Tap targets on phones are at least 44 pixels. No functional text is smaller
than 12 pixels. Colour is never the only signal for a task's area or status.

## 8. Foundation: testing and done

- The task engine's date rules are covered by unit tests: anchoring, moving
  with an event, and staying put after a manual reschedule.
- Services are tested against a real Postgres.
- One end-to-end test covers first-run setup, sign-in, adding a task, marking
  it done, and seeing it in the log.
- Data files are validated in CI.

The foundation is done when a self-hoster can start it with Docker Compose,
create the owner account, set up the yard, invite a second person, add
events and tasks, see them in This Week and Calendar, see soil temperature,
and do everything except account administration (areas, events, tasks, the
log and soil readings) through the API with a key.

## 9. Decided already for later projects

These are recorded so later designs start from them. Each project still gets
its own design.

**Lawn**

- Lawn areas have a size and a grass type. A yard can have several areas
  with different grasses, and each area gets its own plan, amounts and
  nitrogen limit.
- The owner's lawn has two grasses: St. Augustine (the Palmetto cultivar)
  and bermudagrass. These are the first two grass entries to write, and a
  grass entry must be able to record a cultivar.
- Open for the lawn design: whether the two grasses are in separate areas or
  mixed in one, and what the app does for a mixed area.
- Grass types are data entries with a yearly nitrogen range and a feeding
  window, sourced from Clemson's maintenance calendars.
- Products are data entries: name, type, granular or liquid, analysis, a
  default label rate with its source, reapply interval, and a link to the
  label. Users can add their own. Published rates for one product can
  differ, so the default is stated and can be overridden.
- A plan starts from a product and a first application date; the app spaces
  the rest through the feeding window.
- The app plans to what the grass type allows and explains why, and the user
  can override. A plan can hold several products; nitrogen is summed across
  them.
- Amounts are worked out per area for granular and liquid products,
  including water for a tank mix.
- Pre-emergent timing follows soil temperature, with a date as fallback.
- To verify when building: the bermudagrass yearly nitrogen figure (3 to 5
  lb per 1,000 sq ft came from a search snippet, not the factsheet).

**Plants and trees**

- Plant entries carry events (such as bloom window by zone) and care tasks
  anchored to them.
- The user adds plants they own and where they are.
- The user can tap to confirm an event, such as "finished blooming"; tasks
  move to match.
- First data covers the Southeast, USDA zones 7 to 9.

**Beds**

- Beds are grids of one-foot squares with a plant count per square.
- Sow, transplant and harvest dates come from the frost dates.
- Each season's layout is kept, for crop rotation.

**Reminders**

- A weekly "this week in your yard" email by default, with separate
  reminders only for time-sensitive items.
- Email through the self-hoster's own mail settings; emails can carry a
  one-tap confirm link.
- Phone notifications through the installed web app, which needs HTTPS.
- A calendar feed after that. Relay apps such as ntfy are a later add-on.

**AI helper**

- Optional. The install owner supplies a key. Nothing else depends on it.
- Claude through the official TypeScript SDK, behind a small interface so
  other providers can be contributed.
- A question is answered from the plant's data entry, the yard's zone and
  the entry's sources. The reply includes suggested tasks the user can
  accept, edit or discard. Accepted tasks are marked as AI-suggested.
- The model is a setting, defaulting to Claude Opus 5.6.
- Added on 2027-01-01, from the Lawn design conversation: the owner wants
  to link or add their own model in Settings and send to it directly, with a
  chat inside the app. A chat can be started from the lawn program screen
  with the current plan in front of the model, to ask things such as "my
  soil test said I need more X; will the current plan help, and what else
  should be added?" Soil test results can be entered in the app. The app
  gives the model what it needs going in: lawn areas, common products, soil
  test results and the plan. The model helps check things over or create a
  plan, and an MCP server lets it do things in the app. Until then Lawn has
  "Copy the plan", which produces the text such a chat would start from. See
  section 17 of `2027-01-01-home-turf-lawn-design.md`.

**Home Assistant**

- The foundation's API and the Reminders calendar feed are the base.
- A proper integration follows in its own repository, showing tasks as a
  calendar and sensors.

## 10. Left to the builder

- Exact versions and the pnpm workspace layout.
- Whether pages use SvelteKit's remote functions or load functions and form
  actions, depending on what is stable in the pinned version.
- Table and column names, and the internal shape of the service modules.
- How the lawn texture and patterns are produced (SVG, CSS or images).
- The exact colour values, within the direction in section 7.
- Producing the first set of icons and drawings.

## 11. Calls made by the writer

For the owner to check while reading. Each is marked **(call)** above.

1. Background jobs use pg-boss and run in the same process as the web app.
2. Images are published to GitHub's container registry for amd64 and arm64.
3. Members can do everything except manage accounts, keys and settings.
4. Password reset is a server command until mail exists.
5. One catalog table for all data kinds. User overrides are per field;
   removed entries are retired, not deleted.
6. The launcher shows only tools that exist.
7. Windows are not draggable; one tool is open at a time.
8. A destructive button variant is added to the three the owner saw.
9. Drawings start at one per category.
10. The lawn pattern changes once a day.
11. An event is a span with a start and an end; tasks anchor to either edge.
12. The API leaves out only administration, and a key is its own named
    actor that cannot do administration.

## 12. Changes from the owner's review

The owner annotated the first hand-over on 2026-12-31. Four things changed:

- The hardiness zone is picked from a map and frost dates from a calendar
  (6.6). The writer had proposed typing them in.
- US-only units are accepted on the condition that others are easy to add
  later (6.6).
- The lawn pattern always changes on its own, with no picker (7.4). The
  writer had added a setting nobody asked for.
- The API covers everything the app tracks, including the lawn, garden beds
  and plants as they are built (6.12). The earlier wording, "yard data only",
  read as if those were left out.

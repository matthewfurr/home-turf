# Home Turf: task engine design (programs, steps and checks)

Date: 2027-01-01
Status: approved by the owner on 2027-01-01

This extends the foundation's task engine so that a module can run a whole
program of work on it. It is built before the Lawn module, which is its
first user and has its own design, written after this one. The product
design is `2026-12-31-home-turf-design.md`; section 6.8 there describes the
engine as it stands.

Items marked **(call)** were decided by the writer, not the owner. They are
sensible defaults and can be overruled. Section 13 lists them.

## 1. Intent

The foundation's engine knows one thing about timing: a task can follow an
event. That was designed around a fertilizer schedule. Working through the
Lawn design with the owner showed what a year of yard work is really like:

- It is a series of **rounds**, and a round is several things at once: a
  pre-emergent, a fertilizer, two or three liquids, sometimes a job with no
  product such as aeration.
- A round is set off by the yard, not by the calendar: soil warming to 55°F,
  or four to six weeks after the round before it.
- The dates are a best case. When a round goes down late, the ones that
  follow it move.
- Before anything goes down there are things to check: a yearly limit, a
  last safe date, and whether two products can go down together or share a
  sprayer. The owner asks the last question "all the time".

The garden will need the same machinery with different contents: crops with
their own timings, transplants that follow sowing, sprays with their own
rules. So the engine is extended once, in the foundation, and every module
builds on it.

The owner's words for the bar: "The task engine is going to need to be
robust."

## 2. Goals, non-goals, anti-goals

**Goals**

- A module can define a **program**: steps in order, each with what sets
  it off and a list of items.
- A step can be set off by a date, an event, a reading reaching a value, a
  number of days after another step, or a condition that holds now (no rain
  for two weeks).
- Dates are worked out as a best case and move as steps get done. A step
  moved by hand stays where it was put.
- One task per step, with the step's items ticked off inside it.
- Rules are checked before anything goes down. Each finding gives its
  reason and its source, and the household can keep the item anyway, with
  that choice recorded.
- Everything here is in the API and its OpenAPI description.
- Everything the foundation does today keeps working unchanged: hand-made
  tasks, tasks that follow an event, This Week, Calendar, and version 1 of
  the API, which only gains fields and addresses.

**Non-goals (for now)**

- Lawn's own data: area size and grass, products, the calculator, the
  application log. Those are in the Lawn design.
- A step that repeats every so many days inside a window (a spray every 7 to
  10 days while a crop fruits). The Beds design adds it if it needs it;
  section 5.2 says why the shape already allows it.
- A rule that counts back from a future step (no spraying within so many
  days before harvest). Same reason.
- A program that runs once, such as a single crop planting. Every
  program here is yearly. A run is already stored by program and season,
  so the Beds design can add it.
- Go or no-go from today's weather: wind, heat, rain on the way.
- Rules written by the household. Rules come from modules and reference
  data. The household's part is to keep or leave out what a rule flags.
- A hand-made task that follows another task.
- Screens for building a program. The engine has none; each module brings
  its own (Lawn's are in the Lawn design).

**Anti-goals**

- Nagging. A step is one task however many items it holds, and a task
  raised by a condition withdraws itself when the condition ends.
- Silent changes. Anything the engine moves or leaves out says why.
- Blocking. Nothing is forbidden. Every finding can be overridden.
- Advice without a source. Every rule carries a link, and "not known" is an
  answer the engine can give.
- Needing the app opened, or the weather service up. Dates fall back to
  expected dates and tasks still fall due.

## 3. Approaches considered

**Where the timing rules live.** Put to the owner during the Lawn design:

| Option | Trade-off |
|---|---|
| 1. Lawn's own scheduler | All Lawn timing in one tested place. Beds and Plants would each write their own. |
| 2. Foundation anchors only | Every round becomes an event and each task follows the one before. Reuses what is built, but the foundation cannot chain one event to another, so the rules end up split between it and Lawn. |
| **3. Extend the task engine** | Chains, conditions, items and checks become foundation features every module uses. Reopens finished foundation code. |

*Picked by the owner: 3.* The product design assumed fertilizer only, and
the garden will need the same machinery.

**How the engine works out dates.** Decided by the writer **(call)**:

| Option | Trade-off |
|---|---|
| **A. Lay the whole run out each time** | One function takes the program, the events, and what has been done, and returns every step's dates and the reason for each. Stored tasks are then brought in line with it. Rules that need the whole picture (a yearly limit, an item left out making room for a later one) are natural, and the function can be tested with no database. It recalculates more than strictly needed, which does not matter at this size. |
| B. Links that pass changes along | Each task points at the task or event it follows and is moved when that changes, the way the foundation's event anchor works today. Simple for a chain, but limits and left-out items depend on everything else in the year, and the result comes to depend on the order changes arrive in. |
| C. A workflow or rules library | Brings a dependency and its own model of time. It would not know due windows, best-case dates or "moved by hand stays put", and the rules would still be ours to write. |

*Picked: A.*

## 4. Words

| Word | Meaning |
|---|---|
| **Module** | A part of the app that owns programs: Lawn now, Beds and Plants later. |
| **Program** | Steps in order. It runs again each year until changed. |
| **Step** | One round of work: what sets it off, and its items. Lawn calls a step a round. |
| **Item** | One thing in a step. Its content belongs to the module: for Lawn, a product at a rate on some areas, or a job. |
| **Run** | A program in one season: the year, for a yearly program. |
| **Occurrence** | A step in a run, with its dates. Almost always one per step. |
| **Line** | One item on one subject: the fertilizer on the front lawn. Where an item is done, skipped or left out. |
| **Subject** | What an item goes on. For Lawn, a lawn area. |
| **Trigger** | What sets a step off. |
| **Milestone** | An event the engine watches the readings for: "Soil warms to 55°F". |
| **Rule** | Something a module says must hold: a limit, a window, a gap, what may go together. |
| **Finding** | What the engine reports when a rule applies to an item. |

## 5. Programs

### 5.1 What is stored

- **Program:** the module it belongs to, a name, and what it is about
  (the whole yard or one area).
- **Step:** its place in the order, a title, its trigger, and notes.
- **Item:** its place in the step and a payload that the module defines and
  validates. The engine never reads inside the payload. It asks the module
  to describe it (section 9).
- **Run:** a program and a season, which is the calendar year. The daily
  job keeps this year's and next year's runs in being, as it already does
  for the frost events, so January's work is on the Calendar before the year
  turns.
- **Occurrence:** a step in a run, its expected day and due window, the
  best-case ones it started with, why it is where it is, and whether it is
  open, done or skipped.
- **Line:** an item in an occurrence, on one of its subjects. Each line is
  to do, done or skipped on its own, with the day, whatever the module
  recorded when it was done, and the findings against it. An item on two
  areas has two lines **(call)**, so it can go down on the front lawn today
  and the back lawn next weekend, and be left out on one and not the other.
  An item is done when none of its lines is left to do, on the day of the
  last one.

A program changed mid-season changes the steps that are still wholly to
do, in this run and later ones. What is done stays as it was done. An
occurrence with some items done keeps those and takes the change for the
rest.

Deleting a step or an item removes it from runs where nothing of it has
been done. Where something has, it is kept in that run and marked as no
longer in the program.

### 5.2 Triggers

A step has exactly one. Every trigger gives two things: the **expected
day**, which is the day the step is planned for, and a **due window** around
it, which is when its task shows as due.

| Trigger | Says | Expected day | Due window |
|---|---|---|---|
| **Date** | A day of the year (`03-01`) and how many days the window lasts. | That day. | From it, for that many days. |
| **Event** | One of the events that comes round each year, which edge of it, an offset in days, and how many days before and after the window runs. | The edge's date plus the offset: the actual date if confirmed, the expected date if not, as the foundation's event anchor works it out. | From `before` days ahead of the expected day to `after` days past it. |
| **Milestone** | A reading, a direction and a value ("soil temperature rises to 12.8°C"), and the days before and after. | The milestone's date. | The same. |
| **After** | An earlier step of the same program, optionally one item of it, and a shortest and longest gap in days. | The shortest gap after the earlier step. | From the shortest gap to the longest. |
| **Whenever** | A reading, a number of days to look back over, sum or mean, above or below a value, how long the window lasts, and a rest in days. | The day the condition first holds. | From that day. |

A window that opens before the expected day is how "get it down as the soil
nears 55°F" is said: the task shows as due two weeks ahead, while the step
is still planned, checked and counted from on the day itself.

Details:

- **Event** names a yearly series: the two frost dates, any milestone, and
  whatever series later modules add (a plant's bloom). The run for a year
  follows that year's event.
- **Milestone** is the event trigger pointed at a milestone's series. The
  engine makes sure the milestone exists (section 6). It is listed apart
  because modules will reach for it by name.
- **After** counts from the day the earlier step was done: the day of the
  last thing done in it, or of the named item. While the earlier step is
  still to do, it counts from that step's expected day, or today once that
  has passed (5.3). If the earlier step was skipped with nothing done, it
  counts from the expected day the step had **(call)**: skipping one round
  should not move the rest.
- **After** with a named item that is never done (left out, or skipped while
  the rest of the step went ahead) counts from the step as a whole.
- **After** must name a step earlier in the order, so there can be no loop.
- **Whenever** raises an occurrence when its condition holds and none is
  open. While the condition holds and the occurrence is still to do, it
  stays. If the condition stops holding first, the occurrence and its task
  are removed **(call)**: the rain came, so there is nothing to do and
  nothing to log. After one is done or skipped, no new one is raised for the
  rest period.

A repeating trigger and a count-back rule are left out (section 2). Both fit
without changing what is stored: an occurrence already has a number within
its step, which **whenever** uses, and a rule is data the module supplies.

### 5.3 Laying a run out

One function works out a run. It has no database access, so it can be
tested with plain values. It takes:

- the program's steps and items,
- the events the triggers name, with expected and actual dates,
- each occurrence as it stands: open, done or skipped, when, and whether
  its task was moved by hand,
- each item as it stands,
- today's value of any reading a **whenever** trigger watches,
- the module's description of each item and its rules (section 9),
- everything else that counts on the same subjects (section 7.1): what the
  module says was done outside any program, and the lines of the
  neighboring years' runs and of other programs, as they stand,
- the choices the household has recorded (section 7.4),
- today's date.

It returns, for every occurrence: its expected day, its due window, why
they are where they are, and the findings for each of its lines.

How it goes:

1. Steps are taken in order. Each expected day and window comes from its
   trigger. A done or skipped occurrence keeps what it had. An occurrence
   whose task was moved by hand keeps the window it was given, its expected
   day is the first day of that window, and the steps after it count from
   that.
2. Lines are then placed on a timeline: a done line on the day it was
   done, a line still to do on its occurrence's expected day, or **today
   once that day has passed and the step is still to do (call)**. So a
   feeding that is six weeks overdue is
   checked as going down now, not six weeks ago, and is left out if its last
   safe date has passed. The steps that follow it count from today too, and
   slide a day at a time until it is done, so they do not pile up beside it.
3. The rules are checked along the timeline in date order (section 7). An
   item a rule leaves out adds nothing to any total, so leaving one out can
   make room for a later one.

The result is then written down, in one transaction per run:

- Occurrences are created, moved or, for **whenever**, removed.
- Each occurrence that has at least one line to do has one task (section
  8). An occurrence whose lines are all left out has none, so nothing falls
  due. It still shows in the module's own screens, with the reasons.
- Done and skipped occurrences are never changed.

Laying the same run out twice changes nothing the second time.

When a run changes, any other run that shares a subject with it is laid out
again after it: next year's, and another program's. Where two programs
compete for the same limit, the one created first is placed first
**(call)**.

A run is laid out again after anything that could change the answer: the
program or one of its steps or items is changed; an item or a task is
done, skipped, put back or moved by hand; an event's dates change; a choice
is recorded or taken back; and every day, after the readings are fetched.

### 5.4 Saying why

Each occurrence remembers its best-case window, set when the run is first
laid out and again whenever the program is changed. With that and the
reason returned by the function, a module can say, in words:

- what set the step off: "Soil reached 55°F on Feb 24";
- when it is expected and on what grounds: "around Oct 8, from the five-year
  average";
- how far it moved and why: "Moved 3 weeks later, because Round 3 went down
  on May 22";
- that it was put there by hand.

The engine returns these as data (which step, which date, how many days).
The module turns them into sentences.

## 6. Readings and milestones

### 6.1 Readings

The foundation stores daily soil temperature from Open-Meteo. This adds:

- **Rainfall:** the day's total, fetched by the same daily job from the same
  service, stored in millimeters. The first fetch goes back 92 days, the
  most the service offers in one request.
- **Past soil temperature:** five full years of daily values at the same
  depth, fetched once when the yard is set up and again if it moves, from
  Open-Meteo's archive of past forecasts. They are stored with the daily
  readings as one series.
- **The forecast:** the same request that fetches recent days asks for the
  16 days ahead as well. Forecast days are used that day and not stored.

When the yard moves, the stored readings belong to the old place. They are
cleared and fetched again.

**A second source of soil temperature.** Open-Meteo needs no account, so it
is what every install starts with. The owner reads soil temperature from
Agromonitoring today. It measures at 10 cm, about 4 inches, which is the
depth NC State gives its crabgrass figure at. So it comes in here:

- Settings → Yard profile gains one field, for the owner only: an
  Agromonitoring key.
- With a key, the daily job also asks Agromonitoring for the yard's soil
  temperature. It gives two values a day. The day's figure is their mean.
- **With a key set, Agromonitoring is the source used for soil
  temperature**: in the top bar, on the Calendar, and for milestones. The
  owner decided this. On a day it has no reading, Open-Meteo's is used.
- Open-Meteo still supplies the forecast and the five past years.
  Agromonitoring has no soil forecast, and no past readings on its free
  account. So a milestone's expected date comes from Open-Meteo and its
  confirmed date from Agromonitoring. The two measure at different depths,
  so an expected date can be a few days out. The confirmed date is the one
  that sets a step off.
- Agromonitoring works on a field outline of at least one hectare. The app
  registers a square of that size centered on the yard, and again if the
  yard moves.
- Each stored reading keeps its source, and the API says which source each
  day's figure came from.
- Agromonitoring's documentation states no limits and no attribution rule
  for the free account, and its terms of use could not be read on
  2027-01-01. The owner, who uses the service today with their own key, was
  told this and answered: "We're good." Nothing waits on the terms.

Open-Meteo's terms allow free non-commercial use within limits far above
what this needs, and ask for a link wherever the data is shown. The top bar
already carries it. Any new screen that shows a reading carries it too.

A reading a trigger can name is called a **measure**. There are two: soil
temperature (the day's mean, in °C) and rainfall (the day's total, in mm).
A module can add one by supplying where its daily values come from.

### 6.2 Milestones

A milestone is a one-day event that the engine confirms from the readings.
It is stored with the other events, so it is on the Calendar and a hand-made
task can follow it.

- It is identified by measure, direction and value, and there is one a year.
  Its title is made from them: "Soil warms to 55°F".
- The engine creates one when a trigger first names it, and keeps this
  year's and next year's in being.
- **When it has happened.** Rising: the first day, counting from January 1,
  that begins three days running at or above the value. Falling: the first
  day, counting from July 1, that begins three days running at or below it.
  Three days keeps one warm afternoon from counting, and July 1 keeps a cold
  spring from being read as autumn **(call)**. The engine then records that
  first day as the event's actual date.
- **When it is expected**, worked out daily until it happens:
  1. If the readings and the 16-day forecast together show it happening,
     that day.
  2. Otherwise the middle one of the days it happened in each of the past
     five years, but never a day the forecast has already ruled out: if that
     day is inside the forecast, the day after the forecast ends.
  3. If there is no past data, a date the module supplied with the trigger.
- **When the readings stop arriving**, the expected date stays as it was and
  tasks fall due on it.
- **By hand.** Anyone can confirm a milestone themselves, as with any event,
  from their own thermometer. The engine leaves a hand-confirmed milestone
  alone. Taking the confirmation back hands it to the engine again.

Values are stored in the fixed unit and shown in the household's: 55°F is
kept as 12.8°C.

## 7. Checks

### 7.1 What a module tells the engine about an item

For each item, the module's description gives:

- a **label** to show,
- the **subjects** it goes on (for Lawn, lawn areas),
- **tags** that rules can name: the product, its type, its form, anything
  else the module finds useful,
- **contributions:** how much of a measured thing it adds to each subject
  (for Lawn, pounds of nitrogen per 1,000 sq ft, or pounds of a product).

A module can also hand the engine **entries from outside any program**:
something done on a subject on a day, with the same tags and contributions.
Lawn does this for applications logged on their own. They count toward every
rule exactly as a done line does.

Rules look at a subject, not at a run. A limit's year is the calendar year
of the day each line falls on, so a round that slides from December into
January counts in January's year. A gap is measured across the turn of the
year and across programs.

### 7.2 Kinds of rule

A module supplies rules as data. Every rule has a stable key, a reason in
plain words and a source link.

| Kind | Says | Example |
|---|---|---|
| **Limit** | On this subject, the contributions of one kind within a year may not pass a maximum. | Bermuda: no more than 4 lb of nitrogen per 1,000 sq ft a year. |
| **Window** | On this subject, items with this tag belong between two days of the year. | Nitrogen on St. Augustine: May 1 to August 15. |
| **Gap** | On one subject, an item with this tag needs so many days after an item with that tag. | The same fertilizer again: four weeks. |
| **Together** | Whether an item with this tag and an item with that tag can go down the same day, and whether they can share a mix. Each answer is yes, no or not stated, with a note. A rule can answer one and leave the other. | Two liquids: same day yes, same mix not stated. |
| **Module's own** | Anything else the module works out for itself. | This product's label does not list this area's grass. |

### 7.3 What a finding does

Every finding names the item, the subject, the rule, the figures involved
(the total it would reach, the date, the first day it would be allowed) and
the rule's reason and source. It has one of three effects:

- **Left out.** The line is not done until the household says to keep it. It is shown struck through with the reason, it adds
  nothing to totals, and "done" on the task does not touch it. Limit, window
  and gap findings do this, and a module's own finding may.
- **Warning.** The item stays in and the finding shows until acknowledged.
  A "not on the same day" or "not in the same mix" answer does this, since
  the engine cannot tell which of the two should give way.
- **Note.** Shown, nothing to decide: "these two can share a mix", or "not
  known: neither label says". An answer no rule states is "not known".

A finding is against a line, so an item on two areas can be left out on one
and go ahead on the other.

Which lines counted is fixed on the day they are done. A choice made later
does not change a year that has passed. Correcting a done line's own day or
figures (8.1) does change what it counts for.

Leaving out by default is how "plan to what the grass allows, explain why,
and let the owner override" works for everything, not only nitrogen
**(call)**. The owner agreed to it for a feeding pushed past its last safe
date; this applies the same behavior to a feeding put there on purpose,
which then takes one tap to keep.

**Together** is checked for pairs of items in the same occurrence that
share a subject. The module says which pairs are worth an answer (for Lawn,
two liquids), so a round is not buried in notes. A pair with no rule gets
"not known".

A module can also ask the engine the same questions about something that is
not in a program: "would this, on this area, today, break anything?" Lawn
uses that when an application is logged on its own.

### 7.4 Keeping an item

"Keep it" records a choice against the step's item, the rule and the
subject, with who made it and when. From then on that finding shows as kept
and has no effect.

The choice belongs to the program, not to one year, so a round the owner
always runs against a rule is decided once. Taking the choice back restores
the finding.

A choice acts from now on. It changes lines in steps that are still open.
It does not reopen a step that is already done or skipped.

### 7.5 Totals

For each limit rule the engine also returns the running figures for the
run: how much has gone down, how much the plan comes to, and the rule's
maximum and, if it has one, its minimum. A minimum never produces a finding.
It is there so a module can show "the plan comes to 1.5, and this grass
wants 2 to 4".

## 8. Tasks

### 8.1 A step's task

An occurrence's task is an ordinary task: it is in This Week and the
Calendar, and it can be done, skipped, put back and moved by hand.

- Its title comes from the module ("Lawn: Round 4").
- Its origin is `rule`, so it must carry a source link. The module supplies
  one per step.
- Its area is set when every item goes on the same single area, and empty
  otherwise.
- Its due window is the occurrence's.

What differs from a hand-made task:

| Action | What happens |
|---|---|
| **Done** | Every line still to do, and not left out, is done on that day. |
| **A line, or an item, done on its own** | That line, or each of the item's lines still to do, is done. |
| **Skip** | Every line still to do is skipped. |
| **A line, or an item, skipped on its own** | The same, for that line or item. |
| **Put back** | The task and all its lines go back to to-do. What was recorded on each is kept, so doing it again starts from the same figures **(call)**. |
| **A line put back** | That line goes back to to-do. If the task was closed, it is to do again. |
| **A done line corrected** | Its day, or what the module recorded on it, is changed. It stays done, nothing is written to the foundation's log, and the run is laid out again. |
| **Moved by hand** | As today: it stays where it was put. The steps that follow it count from there. |
| **Title or area changed** | Refused: they come from the program. Notes can be changed. |
| **Deleted** | Refused, with a message saying to skip it or change the program. The next layout would only make it again. |

How a task ends up, whichever way its lines were closed: when no line is
left to do, the task is **done** if anything in it was done, on the day of
the last line done, and **skipped** if everything was skipped. The
foundation's log gets the matching entry, so This Week's "recently done"
list reads as it does now.

Each of these tells the module, inside the same transaction, so that it can
keep its own records in step (Lawn writes and removes application records).

The log gets the entries it gets today: one when the task is done, skipped
or put back. Lines do not write to the foundation's log. Their record is
the line itself and whatever the module keeps.

### 8.2 In This Week and the Calendar

A step's task shows how far along it is ("2 of 4 done") and has a link to
the module's page for it. "Done" does all of it. Nothing else changes.

Milestones show on the Calendar like any one-day event, with their expected
date until they happen.

## 9. What a module supplies

A module registers, in code:

- its name;
- the schema of its item payload;
- a function that describes an item (7.1);
- a function that returns the rules for a run (7.2), and optionally its own
  findings;
- a title and a source link for each step;
- the address of its page for an occurrence;
- what to do when a line is done, skipped or put back;
- optionally, entries from outside any program (7.1).

The foundation ships with no module. The engine is proved with a test-only
module, the way the data-file loader was proved with a test-only kind.

## 10. API

Added under `/api/v1`, all described in the OpenAPI document:

- **Programs:** list and read, with steps and items. Add, change, delete
  and reorder steps and items. A payload is checked against its module's
  schema.
- **Runs:** read a program's run for a season: every occurrence with its
  window, its best-case window, why it is where it is, its items and their
  findings, and the totals.
- **Lines:** mark a line, or all of an item's lines, done (with a day and
  the module's details), skipped, or put back. Correct a done line.
- **Choices:** keep an item against a rule, and take that back.
- **Rainfall:** daily totals, in millimeters, like the soil readings.

Changed, by addition only:

- A task says whether it belongs to an occurrence, and if so which, with
  its item counts.
- An event has a new kind, `milestone`, and says what it watches.
- Soil readings reach back five years, and each says which source it came
  from.

Creating and deleting a program is the module's business. Lawn keeps
exactly one, so the API offers no way to add a second.

Exact addresses and field names are left to the builder, in the style of
the existing ones.

## 11. Testing and done

- **The layout function**, as unit tests with plain values: each trigger; a
  late step moving the ones after it; a step moved by hand; a skipped step;
  an item left out making room for a later one; an overdue step checked as
  of today, with the steps after it sliding; a round that crosses into
  January; an entry from outside the program counting toward a limit; the
  same input twice.
- **Milestones**, with made-up readings: one warm day does not count; three
  do; a cold spring is not autumn; the expected date from the forecast, from
  past years and from the module's date; readings that stop.
- **Two sources:** a day with both, a day with only one, a key that stops
  working, and the yard moving.
- **Each kind of rule**, including a finding on one of an item's two
  lines, a kept line, and a choice made after a step was done.
- **Against a real Postgres:** bringing stored tasks in line; every row of
  the table in 8.1 in both directions, and each way a task can end up; the
  module being told.
- **The API:** each new address, and the OpenAPI document checked against
  the schemas as it is today.
- **End to end:** a milestone on the Calendar, confirmed by a fetched
  reading.

Done when a test-only module can define a program that uses every
trigger, and the tests show its tasks appearing, moving, being left out and
kept, and being done from This Week, from an item, and through the API; and
when every foundation test still passes untouched.

## 12. Left to the builder

- Table and column names, and whether items' payloads are JSON columns.
- How findings are keyed and stored.
- How the module registry is laid out in code.
- Exact API addresses and field names.
- How a run is locked while it is laid out.
- Which Open-Meteo address serves the five past years, checked against its
  documentation when building. On 2027-01-01 the past-forecast archive
  offered soil temperature at 6 cm from about 2022, and the long archive
  offered a 0 to 7 cm layer back to 1940.

## 13. Calls made by the writer

For the owner to check while reading. Each is marked **(call)** above.

1. The engine lays the whole run out each time, in one function (section 3).
2. An item has a line for each subject it goes on, and each line is done on
   its own (5.1).
3. A step still to do after its window opens is treated as going down
   today, for checks and for the steps after it (5.3).
4. A skipped step does not move the steps after it (5.2).
5. A task raised by a condition is removed if the condition ends before it
   is done (5.2).
6. A milestone needs three days running, and a falling one is looked for
   from July 1 (6.2).
7. A flagged line is left out until kept, for every rule that can leave one
   out, not only nitrogen (7.3).
8. Putting a step's task back puts all its lines back, keeping what was
   recorded (8.1).
9. Where two programs compete for one limit, the older is placed first
   (5.3).

The owner checked calls 1 to 8 on 2027-01-01 and accepted them. Call 9 was
made after that.

Also decided by the writer, and easy to change: the engine has no screens of
its own beyond the one settings field; a step's task cannot be deleted or retitled; five years of past
soil temperature; rainfall fetched 92 days back; every program is yearly
for now.

## 14. Decided by the owner

- Extend the task engine, not a scheduler inside Lawn (section 3).
- A program holds many products and jobs with no product, not one
  fertilizer.
- Dates are a best case and follow what is actually done. A late
  application moves the later ones in its series.
- The grass's limits win over that shifting: a feeding pushed past its last
  safe date is dropped and the app says why.
- A dry spell should prompt watering, which needs rainfall.
- Agromonitoring is where the owner reads soil temperature today. If a key
  is set, it is the source used for soil temperature.
- The engine must answer "can these go down together" and "can I mix the
  liquids".
- One task per step with its items inside, as shown in the Lawn mockup.

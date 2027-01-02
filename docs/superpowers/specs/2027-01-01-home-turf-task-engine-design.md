# Home Turf: task engine design (programs, steps and checks)

Date: 2027-01-01
Status: approved by the owner on 2027-01-01. Brought in line with the built
engine on 2027-01-01, with the owner's four later decisions (section 14).
The last section lists what changed.

This extends the foundation's task engine so that a module can run a whole
program of work on it. It is built before the Lawn module, which is its
first user and has its own design, written after this one. The product
design is `2026-12-31-home-turf-design.md`; section 6.8 there describes the
engine as it stands.

Items marked **(call)** were decided by the writer, not the owner. They are
sensible defaults and can be overruled. Section 13 lists them, along with
the calls made while the engine was being built.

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
- **Step:** its place in the order, a title, its trigger, and notes. A step
  with no title is called "Step 4" after the place it has now, so the number
  follows when the order changes.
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
  last one that was done. So an item done on one area and skipped on the
  other is done. A left-out line counts as left to do until its step is
  closed or has nothing else due.

A program changed mid-season changes the steps that are still wholly to
do, in this run and later ones. What is done stays as it was done. An
occurrence with some items done keeps those and takes the change for the
rest.

Deleting a step or an item removes it from runs where nothing of it has
been done or skipped. Where something has, that is kept in the run and
marked as no longer in the program. Its lines still to do are dropped from
every open step. A step or an item that another step counts from cannot be
deleted until that other step is changed.

### 5.2 Triggers

A step has exactly one. Every trigger gives two things: the **expected
day**, which is the day the step is planned for, and a **due window** around
it, which is when its task shows as due.

| Trigger | Says | Expected day | Due window |
|---|---|---|---|
| **Date** | A day of the year (`03-01`) and how many days the window lasts. | That day. | From it, for that many days. |
| **Event** | One of the events that comes round each year, which edge of it, an offset in days, and how many days before and after the window runs. | The edge's date plus the offset: the actual date if confirmed, the expected date if not, as the foundation's event anchor works it out. | From `before` days ahead of the expected day to `after` days past it. |
| **Milestone** | A reading, a direction and a value ("soil temperature rises to 12.8°C"), the days before and after, and optionally a usual date to fall back on. | The milestone's date. | The same. |
| **After** | An earlier step of the same program, optionally one item of it, and a shortest and longest gap in days. | The shortest gap after the earlier step. | From the shortest gap to the longest. |
| **Whenever** | A reading, a number of days to look back over, sum or mean, above or below a value, how long the window lasts, and a rest in days. | The day the condition first holds. | From that day. |

A window that opens before the expected day is how "get it down as the soil
nears 55°F" is said: the task shows as due two weeks ahead, while the step
is still planned, checked and counted from on the day itself.

Details:

- **Event** names a yearly series: the two frost dates, any milestone, and
  whatever series later modules add (a plant's bloom). The run for a year
  follows that year's event. The offset can be negative, for "six weeks
  before the last frost", and runs up to 730 days either way. The edge is
  stored, but only the start of an event is used so far: every yearly event
  there is today lasts one day. A module with events that last longer has to
  add the other edge first.
- **Milestone** is the event trigger pointed at a milestone's series. The
  engine makes sure the milestone exists (section 6). It is listed apart
  because modules will reach for it by name.
- **After** counts from the day the earlier step was done: the day of the
  last thing done in it, or of the named item. While the earlier step is
  still to do, it counts from that step's expected day, or today once that
  has passed (5.3). If the earlier step was skipped with nothing done, it
  counts from the expected day the step had **(call)**: skipping one round
  should not move the rest. A step with nothing due, because every item left
  in it is left out, counts the same way as a skipped one. The owner decided
  this. If part of such a step was done, the steps after it count from the
  last thing done in it.
- **After** with a named item that is never done (left out, or skipped while
  the rest of the step went ahead) counts from the step as a whole.
- **After** must name a step earlier in the order, so there can be no loop.
- **After** a **whenever** step counts from its latest occurrence.
- **Whenever** raises an occurrence when its condition holds and none is
  open. While the condition holds and the occurrence is still to do, it
  stays. If the condition stops holding first, the occurrence and its task
  are removed **(call)**: the rain came, so there is nothing to do and
  nothing to log. That holds even if someone moved the task by hand. One
  with something already done in it stays. After one is done or skipped, no
  new one is raised for the rest period.
- **Whenever** looks at the days before today. If any of those days has no
  reading, the condition is "not known". Nothing new is raised then, and an
  open task is left as it is, since the missing day could be the one that
  decides it.
- **Whenever** watches for this year's run only. On January 1 last year's
  open occurrence goes, unless something in it was done, and the new year
  starts without a rest period.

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
   that. A step whose trigger has no day, because its event or the step it
   counts from has none, is reported as having no date. If it was already
   open, it keeps the dates and the task it had.
2. Lines are then placed on a timeline: a done line on the day it was
   done, a line still to do on its occurrence's expected day, or **today
   once that day has passed and the step is still to do (call)**. So a
   feeding that is six weeks overdue is
   checked as going down now, not six weeks ago, and is left out if its last
   safe date has passed. The steps that follow it count from today too, and
   slide a day at a time until it is done, so they do not pile up beside it.
3. The rules are checked along the timeline in date order (section 7). An
   item a rule leaves out adds nothing to any total, so leaving one out can
   make room for a later one. Yearly limits have one exception to date
   order. What is already done, and what counts from outside this run, is
   added up first, whatever its date. The run's own lines still to do then
   take what is left, in date order. Gaps and windows go by the dates alone.
4. A step whose lines still to do are all left out has **nothing due**. The
   steps after it stop waiting for it: they count from its own expected day,
   or from the last thing done in it, and no longer slide each day. That can
   change what is left out later, so the run is worked out again with that
   step settled, earliest step first, until no more are found. A step with
   no items counts as having nothing due too. Keeping an item brings the
   step back, and the steps after it count from it again.

The result is then written down, all or nothing:

- Occurrences are created, moved or, for **whenever**, removed.
- Each occurrence that has at least one line to do, and not left out, has
  one task (section 8). An occurrence whose lines are all left out has none,
  so nothing falls due. It stays open and still shows in the module's own
  screens, with the reasons and "Keep it". The exception is a task someone
  moved or put back by hand, which stays (8.1).
- When a task goes this way, the note on it is kept with the step and is on
  the next task the step gets.
- An open occurrence that had lines and has none left to do is closed. This
  happens when the last of them is dropped from the program. It is done, on
  the day of its last line done, or skipped if nothing was done.
- Done and skipped occurrences are never changed.

**When the year ends.** A step from a past season that had nothing due on
December 31 of its year is closed with that year: done on the day of its
last line done, or skipped if nothing was done. What was still to do in it
is skipped. The engine looks at December 31 and not at today, so a feeding
left out by last year's nitrogen limit does not come back in January and use
up the new year's. Two kinds of step are not closed this way: one whose task
someone placed by hand, which waits for that person, and a **whenever**
step, which follows its condition. A step that did have something due on
December 31 stays open (section 13, "Not decided yet").

Laying the same run out twice changes nothing the second time.

When a run changes, any other run that shares a subject with it is laid out
again too: next year's, and another program's. Where two programs compete
for the same limit, the one created first is placed first **(call)**. Within
a program the earlier year is placed first. A run counts what every other
run has done, and what the runs placed before it still plan. It does not
look at the plans of runs placed after it.

A run is laid out again after anything that could change the answer: the
program or one of its steps or items is changed; an item or a task is
done, skipped, put back or moved by hand; an event's dates change; a choice
is recorded or taken back; and every day, after the readings are fetched.

### 5.4 Saying why

Each occurrence remembers its best-case window, set when the run is first
laid out. For steps still open it is set again only when a change to the
program changes what dates are worked out from: a trigger, the order of the
steps, a step added or removed, or the removal of an item that a trigger
names (which the app refuses for now, 5.1). New notes, a new title, or an
item added or changed leave it alone, so "moved 3 weeks later" survives
them. The owner decided this. With the best case and the reason returned by
the function, a module can say, in words:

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
  most the service offers in one request. After a gap of more than a week,
  rainfall and soil temperature are both asked for 92 days back again, so an
  outage leaves no hole.
- **Past soil temperature:** five full years of daily values at the same
  depth, and this year's from January 1 up to where the stored readings
  begin. They are fetched once when the yard is set up and again if it
  moves, from Open-Meteo's archive of past forecasts. They are stored with
  the daily readings as one series.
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
- The key is tried as it is saved. One that Agromonitoring refuses is not
  saved, the form says so, and any earlier key stays. If the service cannot
  be reached, the key is saved and the form says the first reading will come
  later. Removing the key removes the readings that came with it.
- With a key, the app also asks Agromonitoring for the yard's soil
  temperature a few times a day. It gives two values a day. The day's figure
  is the mean of the values collected.
- **With a key set, Agromonitoring is the source used for soil
  temperature**: in the top bar, on the Calendar, and for milestones. The
  owner decided this. On a day it has no reading, Open-Meteo's is used.
- Open-Meteo still supplies the rainfall, the forecast, the five past years
  and the earlier part of this year. Agromonitoring has no soil forecast,
  and no past readings on its free account. So a milestone's expected date
  comes from Open-Meteo and its confirmed date from Agromonitoring, on the
  days it has a reading. The two measure at different depths,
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
what this needs, and ask for a link wherever the data is shown. The owner
decided that it is credited wherever its data is used:

- The top bar carries the link beside the soil temperature. With an
  Agromonitoring key it names Agromonitoring as the source of the reading
  and keeps the Open-Meteo link.
- The detail of a milestone that has not happened yet says what its expected
  date rests on: the forecast, past years or the usual date. It carries the
  link when that is the forecast or past years.
- Any new screen that shows a reading carries the link too.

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
  first day as the event's actual date. Only days that are over count.
- **When there is too little to go on.** If the year's readings begin after
  the day the search starts (January 1 or July 1), the engine cannot know
  which day was the first. It then neither confirms the milestone nor moves
  its expected date. Anyone can still confirm it by hand.
- **When it is expected**, worked out daily until it happens:
  1. If the readings and the 16-day forecast together show it happening,
     that day.
  2. Otherwise the middle one of the days it happened in each of the past
     five years.
  3. If there is no past data, the **usual date**: one the module supplied
     with the trigger. It is kept with the milestone.

  A day from 2 or 3 is never one that the readings or the forecast have
  already ruled out. If it falls among the days they cover, the day after
  they end is used. An expected date never leaves its year: a milestone not
  reached by the end of it is expected on December 31.
- **What the date rests on**, the forecast, past years or the usual date, is
  recorded with the milestone.
- **When the readings stop arriving**, the expected date stays as it was and
  tasks fall due on it. The same goes for a day when the weather service
  cannot be reached. Readings already stored can still confirm a milestone
  that day.
- **When the yard moves**, what the engine confirmed this year and next is
  taken back, and worked out again from the new place's readings. Past years
  keep theirs, and so does anything confirmed by hand.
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
  the engine cannot tell which of the two should give way. An item whose
  content no longer fits what its module expects gets one too, asking for it
  to be edited, and counts toward nothing until it is.
- **Note.** Shown, nothing to decide: "these two can share a mix", or "not
  known: neither label says". An answer no rule states is "not known".

A finding is against a line, so an item on two areas can be left out on one
and go ahead on the other.

Which lines counted is fixed on the day they are done. So is what each
counted for: a done line keeps its item's tags and amounts as they were that
day, even if the item is changed or deleted later. A choice made later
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
"not known". A rule's note is shown with its answer. If one rule answers for
the day and another for the mix, both notes are.

A module can also ask the engine the same questions about something that is
not in a program: "would this, on this area, today, break anything?" Lawn
uses that when an application is logged on its own. The answer covers
limits, windows and gaps, by the rules of every program of that module still
in use. It is checked against what has already been done, in any program or
outside one, and not against what is only planned: what really happens comes
first, and the plans are laid out around it.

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
wants 2 to 4". What a program placed earlier still plans on the same subject
is in the plan's figure, and not in what has gone down.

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
| **Done** | Every line still to do, and not left out, is done on that day. If nothing in the task is due, there is nothing to mark as done, and a message says to keep an item or skip the step. |
| **A line, or an item, done on its own** | That line, or each of the item's lines still to do, is done. One that is left out has to be kept first. |
| **Skip** | Every line still to do is skipped, the left-out ones too. |
| **A line, or an item, skipped on its own** | The same, for that line or item. |
| **Put back** | The task and all its lines go back to to-do. What was recorded on each is kept, so doing it again starts from the same figures **(call)**. If everything in it is then left out, the task stays on the dates it had, as if moved there by hand. |
| **A line put back** | That line goes back to to-do. If the task was closed, it is to do again. A line a rule now leaves out can be put back too. If that leaves nothing due, the step is open with no task until an item is kept, unless its task was placed by hand. In a year that is over, the step keeps a task on its old dates instead, so that it is not closed again at once. |
| **A done line corrected** | Its day, or what the module recorded on it, is changed. It stays done, nothing is written to the foundation's log, and the run is laid out again. |
| **Moved by hand** | It stays where it was put, even when every item in it is left out there. The steps that follow it count from there, or from the last thing done in it if part is done and the rest is left out. |
| **Title or area changed** | Refused if either differs from what it was: they come from the program. Notes can be changed. |
| **Deleted** | Refused, with a message saying to skip it or change the program. The next layout would only make it again. |

**A hand move is never refused for leaving every item left out.** The owner
decided this. The task stays in This Week where it was put, and each
left-out item's "Keep it" can be reached from it, on the module's page. It
is there until an item is kept and done, or the step is skipped or moved.

Putting something back is refused in two cases: the item is no longer in the
program for that area, or the step is no longer called for, as when the rain
has come.

How a task ends up, whichever way its lines were closed: when no line is
left to do, the task is **done** if anything in it was done, on the day of
the last line done, and **skipped** if everything was skipped. Left-out
lines do not hold it open once someone has dealt with the rest. In a step
whose task was placed by hand they do, until each is kept and done or is
skipped, unless the whole task is marked done. The
foundation's log gets the matching entry, so This Week's "recently done"
list reads as it does now.

Each of these tells the module, inside the same transaction, so that it can
keep its own records in step (Lawn writes and removes application records).

The log gets the entries it gets today: one when the task is done, skipped
or put back. Lines do not write to the foundation's log. Their record is
the line itself and whatever the module keeps.

### 8.2 In This Week and the Calendar

A step's task shows how far along it is ("2 of 4 done", leaving out what is
left out) and has a link to the module's page for it. "Done" does all of it.
Its menu offers Reschedule, Skip and Edit notes, and no Delete. Nothing else
changes.

Milestones show on the Calendar like any one-day event, with their expected
date until they happen.

## 9. What a module supplies

A module registers, in code:

- its name;
- the schema of its item payload;
- a function that describes an item (7.1);
- a function that returns the rules for a run (7.2), and optionally its own
  findings. It can be asked for those several times in one layout, as steps
  move, so the same lines must always get the same answer;
- a title and a source link for each step;
- the address of its page for an occurrence;
- what to do when a line is done, skipped, put back or corrected;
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
  findings, the steps that have no date, and the totals.
- **Lines:** mark a line, or all of an item's lines, done (with a day and
  the module's details), skipped, or put back. Correct a done line.
- **Choices:** keep an item against a rule, and take that back. Both answer
  with the program's run for this year, or with nothing if it has none.
- **Rainfall:** daily totals, in millimeters, like the soil readings.

Changed, by addition only:

- A task says whether it belongs to an occurrence, and if so which, with
  its item counts.
- An event has a new kind, `milestone`, and says what it watches and what
  its expected date rests on.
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
when every foundation test still passes. A foundation test may change only
to take in the new fields on events, tasks and soil readings, and the daily
fetch now bringing rainfall with the soil temperature.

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

For the owner to check while reading. Calls 1 to 9 are marked **(call)**
above.

1. The engine lays the whole run out each time, in one function (section 3).
2. An item has a line for each subject it goes on, and each line is done on
   its own (5.1).
3. A step still to do after its expected day is treated as going down
   today, for checks and for the steps after it (5.3). The owner has since
   decided that a step with nothing due no longer holds up the steps after
   it (section 14).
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

**Made during the build.** The design was silent or the plan was wrong, and
whoever ran the build decided. The owner has not checked these one by one.

*Steps and dates*

10. A step with no title is called by its current place, "Step 4" (5.1).
11. An item done on one area and skipped on another counts as done (5.1).
12. When an item is deleted, its lines still to do are dropped from every
    open step. An item or step that another step counts from cannot be
    deleted first (5.1).
13. An event's offset can be up to 730 days before or after. Only the start
    of an event can be followed so far (5.2).
14. A step that follows a **whenever** step counts from its latest
    occurrence (5.2).
15. A missing reading makes a condition "not known": the open task stays and
    no new one is raised (5.2).
16. When its condition ends, a **whenever** task goes even if someone had
    moved it by hand (5.2).
17. A **whenever** step starts afresh each January 1, with no rest carried
    over from December (5.2).
18. An open step whose trigger loses its day keeps the dates and the task it
    had (5.3).
19. For a yearly limit, what is done and what other runs have a claim to
    counts before this run's own plans, whatever the dates (5.3).
20. Runs are placed by the age of their program, then by year. Every run that
    shares a subject is worked out again when one changes (5.3).
21. An open step with no line left to do is closed (5.3).

*Steps with nothing due: details under the owner's decisions 1 and 2*

22. If part of such a step was done, the steps after it count from the last
    thing done, even if its task was moved by hand (5.2, 8.1).
23. A step with no items counts as having nothing due (5.3).
24. Whether a past season's step is closed is judged as of December 31 of its
    year. Keeping an item brings it back only before the year turns. After
    that, the step has to be put back first (5.3).
25. A past season's step whose task was placed by hand is not closed (5.3).
26. A task's note is kept when its task goes because everything in it is left
    out, and returns with the next one (5.3).
27. "Done" is refused on a task with nothing due, with a message that names
    the two ways on: keep an item, or skip the step (8.1).
28. Putting back a whole task that is then all left out keeps it on its old
    dates. Putting back one such line opens the step with no task, except in
    a year that is over (8.1).
29. Left-out lines do not hold a step open once the rest is dealt with,
    except where its task was placed by hand (8.1).

*Readings and milestones*

30. After a gap of more than a week, 92 days of rainfall and soil
    temperature are asked for again (6.1).
31. This year's soil temperature is fetched from January 1, beside the five
    past years (6.1).
32. An Agromonitoring key is tried when it is saved, and a refused one is not
    kept (6.1).
33. An expected date is never a day the readings have ruled out, and never
    leaves its year (6.2).
34. A milestone is not judged when the year's readings start too late (6.2).
35. When the weather service is away, expected dates hold, and stored
    readings can still confirm a milestone (6.2).
36. A yard move takes back what the engine confirmed this year and next, and
    leaves past years alone (6.2).

*Checks, tasks and the API*

37. A done line counts for what its item was on the day (7.3).
38. Asking about something outside a program checks it against what is done,
    by the rules of every program of that module in use (7.3).
39. An item whose content no longer fits gets a warning and counts toward
    nothing. Where two rules answer for one pair, both notes are shown
    (7.3).
40. What an earlier-placed program still plans is in the plan's total, and
    not in what has gone down (7.5).
41. A title or area is refused only when it differs from what the task has.
    Putting back is refused when the item or the step is no longer called
    for (8.1).
42. A step's task offers Reschedule, Skip and Edit notes, and no Delete
    (8.2).
43. Keeping an item, or taking that back, answers with this year's run (10).

**Not decided yet: for the owner.** The engine does something in each of
these cases today, and nobody has settled that it is right.

- **Last year's unfinished steps.** An overdue step "goes down today" (call
  3). So a step that still had something due on December 31 stays open in
  the new year. If its window then closes, it has no task, and it comes back
  when the window opens again. A 2027 round can take a feeding from 2028
  that way. Should unfinished steps carry into the new year at all?
- **Notes lost with their step.** A note on a task is lost when its step is
  removed from the program, or when a dry-spell ("whenever") step ends
  because its condition did.
- **Gaps in closing steps with their year.** December 31 is worked out from
  what is stored now, which leaves three narrow cases. A dropped step can
  come back in January if an open dry-spell step adds to the same yearly
  limit. It can also come back if an overdue step is marked done on January
  1 before the app has done that day's update. And a step that was due on
  December 31 can be closed because of something another program does in
  January.
- **An open date form on the Calendar.** An event's date form closes if
  another save lands while it is open. The foundation did this before the
  engine was built.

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

**Decided on 2027-01-01, after the build.** The writer put four questions to
the owner with a recommendation for each. The owner went with all four
recommendations. The wording here is the writer's.

1. **A step with nothing due counts as skipped.** When every item left in a
   step is left out, the steps after it count from its own expected day, and
   it no longer slides forward each day. A step like that from a past season
   is closed with its year. Keeping an item brings the step back (5.2, 5.3).
2. **Moving a step's task by hand is never refused for leaving every item
   left out.** The task stays where it was put, so each left-out item's
   "Keep it" can be reached from it (8.1).
3. **Open-Meteo is credited wherever its data is used.** The top bar keeps
   the link when an Agromonitoring key is set, and a milestone's detail says
   what its expected date rests on (6.1).
4. **"Moved 3 weeks later" survives most edits.** An edit to a program resets
   it only when it changes what dates are worked out from: a trigger, the
   order of steps, or a step added or removed (5.4).

## 15. Changes since approval

What this document says now that it did not say when the owner approved it.
Changes marked "owner" follow the four decisions in section 14.

- 5.1: an untitled step is named after its place.
- 5.1: when an item is done if its areas ended differently.
- 5.1: what deleting a step or an item drops, and when it has to wait.
- 5.2: how far an event's offset can go, and that only an event's start is
  used.
- 5.2: a step with nothing due counts as skipped for the steps after it
  (owner).
- 5.2: what following a **whenever** step counts from.
- 5.2: what a **whenever** step does when a reading is missing, when its task
  was moved by hand, and on January 1.
- 5.3: a step that loses its day keeps the dates it had.
- 5.3: what counts first toward a yearly limit.
- 5.3: a step with nothing due no longer slides or holds up later steps
  (owner).
- 5.3: a past season's step with nothing due is closed with its year (owner).
- 5.3: a step with no line left to do is closed.
- 5.3: a task's note outlives the task.
- 5.3: the order in which runs are placed, and what each one counts.
- 5.4: which edits reset "moved 3 weeks later" (owner).
- 6.1: readings are fetched again after a gap, and this year's from January
  1.
- 6.1: a key is tried when it is saved, and read a few times a day.
- 6.1: where Open-Meteo is credited (owner).
- 6.2: limits on an expected date, and a record of what it rests on.
- 6.2: when a milestone is not judged, and what happens when the weather
  service is away or the yard moves.
- 7.3: a done line keeps what it counted for.
- 7.3: a warning for an item that no longer fits, and notes from two rules.
- 7.3: what asking about something outside a program is checked against.
- 7.5: how another program's plans show in the totals.
- 8.1: a hand move is never refused for leaving every item left out (owner).
- 8.1: what Done, Skip and putting back do with left-out items, and when
  putting back is refused.
- 8.1: a title or area is refused only when it differs.
- 8.1: when left-out items hold a step open.
- 8.2: how left-out items are counted, and what a step's task menu offers.
- 9: a module's findings can be asked for several times, and it is told of
  corrections.
- 10: what the choice addresses answer with, and two additions to what runs
  and events say.
- 11: what may change in a foundation test.
- 13: calls 10 to 43, and the points not decided yet. Call 3 is narrower.
- 14: the owner's four decisions.

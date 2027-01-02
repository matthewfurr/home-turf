# Home Turf: Lawn design

Date: 2027-01-01
Status: approved by the owner on 2027-01-01. The owner reviewed it in
Plannotator ("Looks good."); the data sheet link, Milorganite and "Copy the
plan" were then added at the owner's request.

The Lawn module: lawn areas, grass and product reference data, the year's
program of rounds, the calculator and the application log.

It is built on the task engine as extended in
`2027-01-01-home-turf-task-engine-design.md`, which is built first. This
document uses that one's words (program, step, item, trigger, milestone,
rule, finding) and does not repeat how they work. The product design is
`2026-12-31-home-turf-design.md`; section 9 there holds what was decided
for Lawn before this, and section 12 below says where this design departs
from it.

The agreed screens are saved as a sketch at
`docs/superpowers/specs/assets/2027-01-01-lawn-screens.html`. It shows
intent, not final styling.

Items marked **(call)** were decided by the writer, not the owner. Section
14 lists them.

## 1. Intent

The owner looks after a lawn with two grasses, St. Augustine (Palmetto) in
one part and bermuda in another, and follows a published program: rounds
through the year, each set off by soil temperature or by the round before,
each a handful of products at their own rates. Today that lives in a book, a
shed and memory.

Lawn puts it in one place. It knows each area's size and grass. It holds the
owner's own program and works out the dates. It says how much of each
product to put down on each area, how much water a liquid goes in, and what
the spreader was set to last time. It checks each round against what the
grass allows and what the labels say. And it keeps a record of what went
down.

## 2. Goals, non-goals, anti-goals

**Goals**

- Lawn areas with a size, a grass and a cultivar.
- One program for the whole lawn, made of rounds the owner builds. An
  item in a round is a product at a rate, or a job with no product, and goes
  on every lawn area or on chosen ones.
- Given a product and a first application, the app lays out the rest to what
  the grass allows and says why. The owner can change any of it.
- Amounts per area for granular and liquid products, with water and the
  hose-end dial figure for liquids.
- The equipment setting used for a product is remembered.
- "Can these go down together, and can they share a mix?" answered from
  the labels, with "not known" where they are silent, and the owner's own
  answer kept once given.
- A log of every application.
- Grass and product facts as data files that cite their sources.
- The whole plan can be copied as text, to paste into an AI model and ask
  it to look the plan over.
- All of it in the API and the OpenAPI description.

**Non-goals (for now)**

- Mowing, dethatching and other work as built-in advice. They can be jobs
  in a round.
- Soil test results. The owner wants to record them eventually, for the AI
  helper to read (section 17).
- Measuring an area on a map. The size is typed.
- Costs, stock on the shelf, shopping.
- More than one program for the lawn.
- A tank-mix calculator that adds several products into one sprayer. The
  app says whether two can share a mix; it works out each product's amount
  on its own.
- A choice of sprayer or spreader. The figures given work for any.
- Seeding, and the waiting times labels give around it.
- A chat with an AI model inside the app. The owner wants it, and it belongs
  to the AI helper project (section 17). "Copy the plan" is the manual way
  until then.

**Anti-goals**

- Bundling anyone's published program. The app ships facts about grasses
  and products. The rounds are the owner's own.
- Copying text from a label, an extension service or a book. Entries state
  facts in our own words and link to the source.
- Guessing. Where no source says, the app says "not known".
- A task per product. A round is one task.

## 3. Approaches considered

**Whose program it is.**

| Option | Trade-off |
|---|---|
| A. One product, one schedule | The product design's shape: pick a fertilizer and a date, get a schedule. Cannot hold a round of five things, a pre-emergent, or a job. |
| B. A program per area | Each area its own rounds. The owner does both areas on the same day, so every round would be entered and ticked off twice. |
| **C. One program for the lawn, items say where they go** | Matches how the work is done. Amounts and limits are still worked out per area. An item can go on one area only, which is how each grass gets its own weed killer. |

*Picked by the owner: C.* Both areas get the same round on the same day,
with different post-emergents.

**Where the timing rules live.** The owner chose to extend the task engine
over a scheduler inside Lawn. See the engine design, section 3.

**Where the program's contents come from.**

| Option | Trade-off |
|---|---|
| A. Ship ready-made programs | Quick to start. The one the owner follows is a paid book and cannot be bundled, and a program invented by us would be advice with no source. |
| **B. The owner builds the rounds; the app lays out what it can source** | More typing once. "Plan from a product" (section 7.3) lays out feedings and pre-emergent from Clemson's figures and the product's label, and says why. The program then stands from year to year. |

*Picked: B* **(call)**.

## 4. Lawn areas

An area of kind `lawn` gains lawn detail:

- **Size.** Typed in square feet.
- **Grass.** One grass type from the reference data.
- **Cultivar.** Free text, with the grass entry's known cultivars offered as
  suggestions. Optional.

The owner's two grasses are in separate parts of the yard, so an area has
exactly one grass. There is no mixed-grass area.

Rules:

- Lawn → Areas adds a lawn area and its detail in one form. Settings → Areas
  still lists every area. A lawn area made there, without detail, shows in
  Lawn as needing a size and a grass, and is left out of amounts and checks
  until it has them.
- Changing an area's size or grass changes what is worked out from then on.
  What the log holds stays as recorded.
- An archived area is dropped from every item that names it. An item left
  with no area shows as needing one.

## 5. Reference data

Three kinds under `data/`. Every entry cites at least one source, is
written in our own words, and says which unit each figure is in, so that it
can be checked against the source as printed.

### 5.1 `grass-types`

| Field | What it is |
|---|---|
| `nitrogenPerYear` | Lowest and highest pounds of nitrogen per 1,000 sq ft a year, with a note on when to use which end. |
| `nitrogenPerApplication` | Lowest and highest per application. |
| `feedingWindow` | First and last day of the year for nitrogen, with a note on the condition behind the first (full green-up). |
| `cultivars` | Names, each with an optional note. |
| `preEmergent` | Spring and fall: a soil temperature, and a date to fall back on. The gap to a second application. Each with its own source. |
| `watering` | How much water at a time, and how many weeks without measurable rain before a dormant lawn needs it. |

The first two entries, as verified against Clemson's factsheets on
2027-01-01:

| | Bermudagrass | St. Augustinegrass |
|---|---|---|
| Nitrogen a year | 2 to 4 lb per 1,000 sq ft; the higher end on sandy soil, the lower on clay | the same |
| Per application | ½ to 1 lb | the same |
| Feeding | early May, after full green-up, to before August 15 | the same |
| Source | HGIC 1216, Bermudagrass Yearly Maintenance Program | HGIC 1218, St. Augustinegrass Yearly Maintenance Program |
| Cultivars | none listed yet | Palmetto, Raleigh, Mercedes, Bitterblue, Floratam, Jade; dwarf: Captiva, Delmar, Sapphire, Seville (HGIC 1211) |

The product design asked for the bermuda figure to be checked. The 3 to 5 lb
it recorded is real but comes from a table in a different factsheet (HGIC
1201, Fertilizing Lawns), which also gives 1 to 4 for St. Augustine. The two
maintenance calendars are the more specific source and agree with each
other, so the entries use 2 to 4 and name HGIC 1201 as a second source with
a note that it differs. The owner can override the range (section 6).

Pre-emergent and watering, also as read on 2027-01-01:

- **Spring pre-emergent.** Clemson gives dates, not a soil temperature:
  mid-February (HGIC 1216, 1218) or March 1 (HGIC 2310) for the coast and
  the middle of the state, mid-March for the piedmont. NC State's TurfFiles
  gives the soil temperature: crabgrass germinates at 53 to 58°F at 4
  inches. The entries use 55°F from NC State, with Clemson's date as the
  fallback.
- **Second application.** 8 to 10 weeks after the first (HGIC 1216, 1218).
- **Fall pre-emergent.** The owner asked for a source. The University of
  Georgia's Extension Bulletin 1394 says annual bluegrass germinates in late
  summer and early fall once soil temperatures fall below 70°F, that the
  herbicide must go down before then, and that a second application in
  winter catches later plants. The University of California's pest notes
  give the same 70°F. So the entries use 70°F, falling, from Georgia.
  Clemson's dates are the fallback: September, with a second 8 to 10 weeks
  later (HGIC 1216, 1218); September 15 to October 1 for the coast and the
  middle of the state (HGIC 2310).
- **Forsythia.** The owner was taught to go by the forsythia turning yellow.
  Extension sources use forsythia as a sign for the spring application
  against crabgrass, not the fall one. Kansas State's turf program, from
  three years of observation, puts crabgrass emergence in thin turf about
  six weeks after forsythia blooms wither, and advises being down two weeks
  before that. The entries give it as a note beside the spring soil
  temperature, with that source. It needs no new feature: a milestone can be
  confirmed by hand, so the owner can confirm "Soil warms to 55°F" on the
  day the forsythia blooms and the round follows.
- **Watering.** Clemson gives no weekly figure. It says to water when the
  lawn shows stress, ¾ to 1 inch at a time (HGIC 1216, 1218, 1207), and, for
  a dormant lawn, when there has been no measurable rain for three to four
  weeks.

The app's soil readings are at about 2½ inches, shallower than NC State's 4.
Shallower soil warms sooner, so the app's milestone comes a little early,
which is the safe side for a pre-emergent. The entry says so.

### 5.2 `products`

| Field | What it is |
|---|---|
| `types` | One or more of: fertilizer, pre-emergent, post-emergent, fungicide, insecticide, soil treatment, other. A bag of fertilizer with a crabgrass preventer in it is both. |
| `form` | **granular** (spread dry), **liquid** (measured by volume, sprayed in water) or **dissolved** (a dry product measured by weight, sprayed in water) |
| `analysis` | N, P and K as percentages. Needed for a fertilizer. |
| `labelRate` | The default rate per 1,000 sq ft, its unit, and the source it was read from. |
| `labelMaxRate` | The most the label allows in one application, if it says. |
| `yearlyMax` | The most the label allows in a year, if it says. |
| `reapply` | Shortest and longest gap between applications, in days, if the label says. |
| `water` | For a liquid: gallons of water per 1,000 sq ft, if the label says. |
| `weightPerGallon` | For a liquid with nitrogen: pounds per gallon, from the label. Without it nitrogen cannot be worked out, so it is required for one. |
| `grasses` | The grass types the label allows, if it lists them. |
| `byGrass` | For a grass whose label figures differ: its own default rate, maximum rate and yearly maximum. Where present it is used for areas of that grass. |
| `cautions` | Short statements of what the label says about using it, in our own words: water it in, apply to a damp lawn, not above 85°F. Shown with the item on a round. |
| `dataSheet` | A link to the product's public label or data sheet. Needed for a bundled entry. |

Published rates for one product can differ between a label, a bag and a
seller's page. The entry states one default and where it was read, and the
owner can override it.

The product design said "granular or liquid". Some weed killers are dry
granules dissolved in water and sprayed, which is neither, so there is a
third form **(call)**. And some labels give a lower rate for one grass than
another, which matters with two grasses in one yard, so a product can carry
figures by grass **(call)**.

The owner buys from three places: thelawncarenut.com, Jonathan Green, and
the local Ace Hardware. A look at the first two on 2027-01-01 shaped the
fields above:

- Combination bags are common: fertilizer with a crabgrass preventer, with a
  broadleaf weed killer, with an insecticide. So `types` is a list
  **(call)**.
- One pre-emergent is sold both as a spreadable granule and as a dry product
  to dissolve and spray, which is the third form.
- Some pages give a rate only as "this bag covers so many square feet". The
  entry's rate is then the bag's weight divided by that area, and says so.
- Labels carry conditions of use that matter at the moment of application.
  Those are `cautions` **(call)**. They are shown, not enforced.

The owner asked for the data sheet link, so that a plan can be handed to
someone else, or to an AI model, to look over against the maker's own
figures. Section 11 says how the plan carries it.

First entries, each written from its label: the products of the main
program in the guide the owner follows, sold at thelawncarenut.com;
Jonathan Green's fertilizers; and Milorganite, which the owner buys at Ace
Hardware. Ace is a shop, not a maker, so anything else bought there is added
as it is bought. Adding a product of your own asks only for a name, its
types, its form and a rate, plus the analysis for a fertilizer. It offers a
box for the data sheet link. Everything else is optional.

### 5.3 `product-pairs`

What two things may do together.

| Field | What it is |
|---|---|
| `a`, `b` | Each a product, or a product type. |
| `sameDay` | yes, no, or left out where the source does not say |
| `sameMix` | the same |
| `note` | Anything the source adds, such as the order to add them in. |

The two answers are looked up separately. For each, the most specific entry
that states it wins: one naming two products beats one naming a product and
a type, which beats one naming two types. At the same level the household's
own entry beats a bundled one. So a product pair that says only "same day
yes" still takes "same mix no" from an entry about its two types.

Two bundled entries at the same level may not disagree. The data check
refuses them.

Bundled entries are written only where a label, or the maker's own
published guidance, says so. Labels are often silent on mixing, so many
pairs will answer "not known" until the owner records an answer. A paid
book cannot be cited as a source that others can check.

"Record my own answer" on a round makes an entry of the owner's for that
pair of products.

### 5.4 What changes in the data-file loader

- **An entry a user adds needs no source.** The foundation's schema asks
  every entry for one. That stays for bundled entries and is dropped for
  the household's own, which are their own knowledge.
- **A user's entry can be changed and retired** by the household. The
  foundation could only create one.

### 5.5 The first products and their data sheets

The owner asked for these to be looked up. They were found on 2027-01-01 in
the shops' and makers' own pages. The figures below are as those pages
state them. The linked sheets themselves were not opened, so the builder
checks each figure against its sheet when writing the entry.

| Product | Types, form | Analysis | Rate as published | Data sheet |
|---|---|---|---|---|
| Yard Mastery Flagship | fertilizer, granular | 24-0-6 | 3 lb per 1,000 sq ft | [label](https://drive.google.com/file/d/1LivGcR8-XQRtzRaDABzr_FYrgsyhV4RQ/view) |
| Yard Mastery Stress Blend | fertilizer, granular | 7-0-20 | 3 lb per 1,000 sq ft | [label](https://drive.google.com/file/d/1BOyW7gVDS0WSDVbxN6ZuCxc81RHD6B2I/view) |
| Yard Mastery Granular Prodiamine | pre-emergent, granular | 0-0-7 | 3 lb per 1,000 sq ft, 2 at the least; 9 lb a year on bermuda and St. Augustine, less on some other grasses | [label](https://drive.google.com/file/d/1vPqdv3-joMxLvSmlCw-Ru2aYY5EJYFHr/view) |
| N-Ext RGS | soil treatment, liquid | 0-0-1 | 3 to 6 fl oz per 1,000 sq ft, in a gallon of water | [sheet](https://cdn.shopify.com/s/files/1/0060/8809/7856/files/RGS_AllLables__SpecSheet_SDS.pdf) |
| N-Ext Humic12 | soil treatment, liquid | 0-0-1 | 6 fl oz per 1,000 sq ft | [sheet](https://cdn.shopify.com/s/files/1/0060/8809/7856/files/Humic12_AllLables__SpecSheet_SDS.pdf) |
| N-Ext Air-8 | soil treatment, liquid | 0-0-5 | a gallon covers 21,300 sq ft, which is 6 fl oz per 1,000 sq ft | [sheet](https://cdn.shopify.com/s/files/1/0060/8809/7856/files/Air8_AllLables__SpecSheet.pdf) |
| N-Ext MicroGreene | soil treatment, liquid | 0-0-2 | 6 fl oz per 1,000 sq ft | [sheet](https://cdn.shopify.com/s/files/1/0060/8809/7856/files/MicroGreene_AllLables__SpecSheet_8c4955e7-4031-488d-a8ec-1f5a3cd5c9cb.pdf) |
| Jonathan Green Veri-Green Nitrogen Rich | fertilizer, granular | 29-0-3 | 3 lb per 1,000 sq ft | [label](https://media.jonathangreen.com/2023/07/VeriGreen-Label-1.pdf) |
| Jonathan Green Veri-Green Crabgrass Preventer plus Lawn Fertilizer | fertilizer and pre-emergent, granular | 20-0-3 | 3.2 lb per 1,000 sq ft | [label](https://www.jonathangreen.com/wp-content/uploads/2024/10/VERIGREEN-Crabgrass-Preventer-Product-Label.pdf) |
| Jonathan Green Summer Survival | fertilizer and insecticide, granular | 13-0-3 | 3.3 lb per 1,000 sq ft; 60 days before another | [label](https://www.jonathangreen.com/wp-content/uploads/2023/07/Summer-Survival_label.pdf) |
| Milorganite | fertilizer, granular | 6-4-0 | one 32 lb bag per 2,500 sq ft, which is 12.8 lb per 1,000 sq ft; every 8 to 10 weeks | [rates](https://www.milorganite.com/what-is-milorganite/rates-and-schedule), [safety sheet](https://www.milorganite.com/download_file/view/292/1166) |

What this list showed:

- The granular prodiamine's yearly maximum differs by grass, which is what
  `byGrass` is for.
- The liquids' own pages say to mix the dose in a gallon of water for each
  1,000 sq ft, which matches the calculator's default.
- Milorganite's maker suggests feeding warm-season lawns on Labor Day and in
  early October. Both are after Clemson's August 15. Those rounds will be
  flagged and left out until kept, as with the owner's guide.
- Three of the links are the shop's own shared files, and could move. An
  entry's data sheet link is an ordinary field, so it is corrected like any
  other.
- Ace Hardware's site refused an automated read. Which Jonathan Green
  products the owner actually uses is theirs to say when the entries are
  written. The others above are the main program of the guide they follow.

## 6. Overrides

The foundation stores a household's own value for one field of a bundled
entry and flags it when a release changes that field. Two cases were left
for this design.

### 6.1 An override whose bundled entry is retired

A retired entry is one whose file has gone. It is kept so that rounds and
log entries pointing at it still read.

- Its overrides stay and keep applying. A round that uses the product still
  works out the same amounts.
- They can still be changed or cleared. Clearing one returns the field to
  the last bundled value.
- No review flag is raised while the entry is retired: there is no new
  bundled value to review.
- If a later release brings the entry back, its overrides are compared with
  the returned values in the usual way.
- A retired product is marked as retired, stays in every round and log
  entry that uses it, and is not offered when adding an item.

### 6.2 An override on one field when a related field changes

An overridden rate was chosen for the product as it was. If a release
changes the analysis, the foundation flags nothing, because the rate's own
bundled value did not move.

- Each kind names its **groups of fields that only make sense together**.
  For products: rate, maximum rate, yearly maximum, analysis, form, water
  and weight per gallon are one group. For grass types: the yearly range and
  the per-application range are one; the feeding window is its own.
- When a release changes any field in a group, every override on another
  field of that group is flagged for review, with what changed: "The
  analysis changed from 24-0-6 to 22-0-6. Your rate of 2.5 lb was set for
  the old one."
- If a release leaves an entry that no longer fits its kind once the
  override is applied (a product changed from liquid to granular, with an
  override in fluid ounces), the override is **set aside**: kept, flagged,
  and not applied until reviewed. Nothing of the household's is deleted.
- Review has two answers. "Keep mine" accepts the new bundled entry as the
  one the override now sits on and clears the flag. "Use Home Turf's"
  clears the override.

### 6.3 Where overrides are made

Products: on the product's own form, field by field, each showing the
bundled value beside the household's. Grass types: from the area's card,
which shows the grass's limits with their source and an "Edit" that
overrides them.

## 7. The program

### 7.1 Rounds

Lawn keeps one yearly program on the engine. A step is shown as a
**round**, numbered in order.

An item's payload is one of:

- **A product:** the product, where it goes (every lawn area, or named
  ones), and optionally a rate. With no rate it uses the product's default,
  and follows it if that changes.
- **A job:** a title, and where it goes.

The triggers the round form offers:

| Offered as | Engine trigger | Window |
|---|---|---|
| On a date | Date | 14 days **(call)** |
| When soil warms to, or cools to, a temperature | Milestone | Expected on the day the soil gets there. Due from 14 days before to 14 days after **(call)** |
| So many weeks after an earlier round | After | From the shorter gap to the longer |

A round that follows an earlier one counts from that round's first
fertilizer, if it has one, and otherwise from when the whole round was done
**(call)**. The gap between feedings exists for the fertilizer's sake, and
the liquids in a round often go down on other days.

If the app has no past soil temperatures for the yard, the form asks for a
usual date along with the temperature.

### 7.2 Watering

The program starts with one step that is not a numbered round: **Check
the lawn for water**, a job on every lawn area, raised when it has not
rained.

- Default: no measurable rain for three weeks, taken as less than a tenth
  of an inch in total over 21 days **(call)**, and not again within 7 days
  of the last one. Three weeks is the shorter end of the only rain-based
  figure Clemson gives, which is for a dormant lawn. For a growing lawn
  Clemson says to go by the signs. So the task is a prompt to go and look.
- Its figures are set from the grass entries when the program is made.
  After that they are the step's own.
- The task's notes give Clemson's advice: the signs of a dry lawn, ¾ to 1
  inch when the whole lawn is dry, and that a dormant lawn still needs water
  after weeks without rain.
- It withdraws itself when rain comes.
- The owner can change its figures or delete it, like any step.

### 7.3 Plan from a product

The owner picks a product. The app proposes rounds, explains them, and adds
them on one tap. After that they are ordinary rounds.

**A fertilizer:**

- The owner says when the first feeding is: a date, or a soil temperature.
- Later feedings follow at the product's own reapply gap. If the label
  gives none, 4 to 6 weeks **(call)**.
- As many as fit before the earliest last-feeding day among the grasses it
  goes on, and inside the lowest yearly nitrogen maximum among them,
  counting what the program already holds.
- The explanation says which of those stopped it: "A fifth feeding would
  land after August 15, when Clemson says to stop."
- A first feeding before the grass's feeding window opens is shown with
  that finding before anything is added.

**A pre-emergent:**

- Spring: the first application at the grass entry's soil temperature, a
  second after the entry's gap.
- Fall: the first at the entry's soil temperature, a second after the same
  gap.
- The owner is not asked for a first application. The timings come from the
  grass entry.
- If the product's yearly maximum does not allow four at its rate, they are
  kept in this order: spring first, fall first, spring second, fall second
  **(call)**. A product that allows three gets both spring applications and
  one in fall.

For any other type of product there is nothing to lay out, and the owner
adds it to rounds directly.

### 7.4 Rules Lawn gives the engine

| Rule | Kind | From |
|---|---|---|
| Nitrogen on an area within its grass's yearly maximum | Limit | Grass type |
| A product within its yearly maximum on an area | Limit | Product |
| Nitrogen on an area inside its grass's feeding window | Window | Grass type |
| The same product on an area no sooner than its shortest reapply gap | Gap | Product |
| Two products the same day, or in the same mix | Together | Product pairs |
| A product on an area whose grass its label does not list | Lawn's own | Product |
| A rate above the label's maximum | Lawn's own | Product |
| More nitrogen in one application than the grass's highest | Lawn's own | Grass type |

The three of Lawn's own leave the item out on that area until kept, like a
limit.

Any product with nitrogen counts toward the nitrogen rules, however little.
The finding gives the amount, so the owner can judge a liquid with a trace
of nitrogen for what it is.

The yearly minimum is shown, never enforced: "the plan comes to 1.5, and
this grass wants 2 to 4".

**Together** is asked for every pair of liquids in a round that share an
area. Pairs with a granular product are reported only when an entry says no.

The guide the owner follows differs from Clemson in two places: it starts
feeding at a soil temperature that arrives before early May, and it puts a
little nitrogen down in fall. Under these rules both items are left out
until the owner taps "Keep it", once. The choice then holds year after year.

### 7.5 Where a step's source link comes from

Every task a module creates must carry a source link. A round's link is its
first product's label. A round of jobs alone, and the watering step, link to
the maintenance calendar of the grass on the first area they cover.

## 8. The calculator

One function, with no database access, used by the round page, the log form
and the Calculator screen.

It takes a product, a rate and one or more areas. The rate is the product's
default unless typed. For a product with nitrogen the rate can be given as
pounds of nitrogen per 1,000 sq ft instead: the product needed is the
nitrogen wanted divided by the nitrogen fraction of the product, which is
the sum Clemson gives in HGIC 1201.

It returns, for each area and in total:

- **Granular:** pounds of product.
- **Liquid:** fluid ounces of product; gallons of water, at the product's
  water rate, or 1 gallon per 1,000 sq ft where the label gives none
  **(call)**; and the strength as fluid ounces per gallon, which is the
  figure a hose-end dial sprayer is set to. Below 8 fl oz per gallon it is
  given in tablespoons as well, since dials are marked that way.
- **Nitrogen** per 1,000 sq ft, for a product that has any. For a liquid
  this uses its weight per gallon.
- **The last setting** used with this product, with the rate and the date
  it went with.

The Calculator screen keeps nothing. It is for working something out.

## 9. The application log

One record for each product put on one area on one day, and for each job
done on an area:

- the day, the area, and the product or the job's title;
- the amount, the rate per 1,000 sq ft, and the nitrogen per 1,000 sq ft;
- the area's size at the time;
- the **equipment setting**, free text ("Spreader 18");
- notes;
- the round item it came from, if any;
- who did it.

The figures are copied in when the record is made, so changing a product or
an area later does not rewrite what happened.

How records come about:

- **Done on a round item** writes one per area the item goes on (one per
  line, in the engine's words), with the
  calculator's amounts and the setting shown on the item. The setting box is
  filled from the last time the product was used, and can be changed before
  tapping.
- **Done on the round's task**, in Lawn or This Week, does the same for
  every item still to do.
- **Log an application** records one on its own, for work outside the
  program, such as spot-spraying weeds. The form runs the same checks as a
  round and shows any finding before saving. Saving keeps the finding on the
  record as shown.

Records on their own count toward the year's limits and gaps exactly as
round items do.

Changing and removing:

- The day, amount, setting and notes can be changed. Changing the amount
  changes the rate and the nitrogen with it. Changing the day of a round
  item's record moves when that item was done, and the rounds that follow.
- A record made on its own can be deleted. One from a round goes when its
  item is put back to to-do. The amount and setting stay with the item, so
  doing it again starts from the same figures.

The foundation's log is untouched: it still gets one entry when a round's
task is done.

## 10. Screens

As in the sketch. Lawn is a tool in the launcher, between Calendar and
Settings, with five screens in a list down the left of its window.

**This year** (the tool's front page)

- A **season strip**: soil temperature through the year, solid for what has
  been read and dotted for the five-year average, with the milestone
  temperatures ruled across, the feeding window shaded, today marked, and
  each round placed along the bottom. The owner chose this over a list
  alone.
- For each area, a **nitrogen bar**: what has gone down, what the plan
  comes to, and the grass's range.
- The **rounds** in order. Each shows what sets it off, when it is due or
  was done, its items, and any reason it moved. A finding shows on the round
  with "Keep it". A left-out item is struck through.
- The watering step, below the rounds, with its figures.
- "Plan from a product" and "Add a round".
- **Copy the plan.** Puts the year on the clipboard as plain text: the yard's
  zone; each area's size, grass and cultivar with the grass's limits and
  their sources; each round with what sets it off, its dates, and each item's
  product, rate, amounts and nitrogen; what was flagged and what was kept;
  the nitrogen totals; and each product's data sheet link. It is the same
  content the API returns for the year, written to be read. The owner asked
  for this as the way to hand a plan to an AI model by hand, for now.

**A round**

- Each item with its amount per area and in total. A liquid also shows its
  water and dial figure.
- A **Setting** box on each product item, and the last setting beneath it.
- **Done** on each item, and "Done: all of it".
- A **Together** line for each pair of liquids: same day, same mix, the
  source, and "Record my own answer".
- "Edit round": its trigger, its items, its notes.

**Areas.** A card per lawn area: name, grass and cultivar, size, nitrogen
this year against the range, the grass's limits with their source.

**Products.** Every product, bundled and the household's own, with types,
form, analysis, default rate and its source, and the grasses on its label.
An overridden field shows both values. A flagged override shows what changed
and the two answers. A retired product says so.

**Log.** Newest first: day, what, where, amount, rate, nitrogen, setting,
which round or "on its own", and who.

**Calculator.** Product, rate or nitrogen, areas; the result beside them.

**First use.** With no lawn area that has a size and a grass, Lawn opens on
Areas. With areas and no rounds, This year offers "Plan from a product" and
"Add a round".

**Phone.** The owner reads this on a phone, and a round is used standing in
the shed, so the phone layout matters as much as the desktop one. The sketch
shows both: open it on a phone, or narrow the window.

- The tool fills the screen, with "Home" to go back, as every tool does.
- The list of screens becomes a row across the top that scrolls sideways and
  stays in view.
- The season strip keeps its size, scrolls sideways, and opens at today.
- Each item on a round stacks: amounts, then the setting, then a full-width
  Done.
- The log, and the table in "Plan from a product", show each row as a card
  with the column's name beside each figure.
- Everything else follows the foundation's quality bar: tap targets of at
  least 44 pixels, and no text under 12.

**Drawings.** A tool icon for Lawn, and one drawing each for a granular
product, a liquid product and a job, in the outlined style. The sketch's are
stand-ins.

## 11. API and units

Added under `/api/v1` and described in the OpenAPI document. A module is not
done until this is true.

- **Lawn areas:** read and set an area's size, grass and cultivar.
- **Reference data:** list and read entries of a kind, with which fields
  are overridden, flagged or set aside. Add, change and retire the
  household's own entries. Set and clear an override. Answer a flag.
- **The program:** through the engine's addresses. Lawn's program is
  found by its module name. Read for a year, it carries everything needed to
  check it in one answer: each area's size and grass with the grass's limits
  and their sources, and each item's product with its figures, its data
  sheet link and its sources. So the whole plan can be handed over to be
  looked at without a second request.
- **Plan from a product:** send a product and a first application, get the
  proposed rounds and the explanation back. Adding them is a second request.
- **Calculate:** send a product, a rate and areas, get the amounts back.
- **Applications:** list, add, change and delete.

Units:

- On screen: square feet, pounds, fluid ounces, gallons, tablespoons,
  inches of rain, Fahrenheit.
- Stored, and in the API: one fixed unit per quantity, metric, as the
  foundation already does for temperature **(call)**: square meters, grams,
  milliliters, millimeters, and rates per square meter. This covers what the
  app records and works out: areas, applications, calculator results,
  readings. The OpenAPI description names the unit of every figure.
- Reference data is the exception. A figure in an entry is always an amount
  with its unit named beside it, in the unit its source prints. That is how
  it is stored, how the API returns it, and how an override or an entry of
  the household's own is sent. It is converted when used.
- All conversion and formatting is in the one units module. It gains area,
  weight, volume, rate per 1,000 sq ft and rainfall.

## 12. Changes from the product design

Section 9 of the product design recorded decisions for Lawn. This design
keeps them except where the conversation with the owner moved on:

| Product design | Now |
|---|---|
| "A plan starts from a product and a first application date; the app spaces the rest." | That is "Plan from a product" (7.3). The plan itself is a program of rounds holding many products and jobs. |
| "Each area gets its own plan." | One program for the lawn. Each area still gets its own amounts and its own nitrogen limit. |
| "Open: separate areas or mixed in one." | Separate. An area has one grass. |
| "Products … reapply interval." | Kept, as a shortest and longest gap. |
| "Pre-emergent timing follows soil temperature, with a date as fallback." | Kept, as a milestone trigger with the date beneath it. Clemson itself gives only the date. |
| "Bermudagrass 3 to 5 lb, to verify." | 2 to 4, from the maintenance calendar (5.1). |
| Section 6.10: Agromonitoring as "an optional second source", added in the Lawn project. | Kept, and moved up: with a key set, Agromonitoring's reading is the day's soil temperature. It is described with the other readings in the engine design, section 6.1. |

## 13. Testing, done, and what is left to the builder

**Testing**

- The calculator as unit tests: granular, liquid, by nitrogen, several
  areas, a liquid with nitrogen, rounding.
- Each rule in 7.4 with made-up grasses and products, including an item
  left out on one of its two areas.
- "Plan from a product": stopped by the window, stopped by the yearly
  maximum, a first feeding before the window, a pre-emergent allowed three
  and allowed two.
- Product pairs: each level of precedence, an answer taken from a less
  specific entry, the household's own answer, and "not known".
- Both override cases in section 6, against a real Postgres, with the
  loader run over changed files.
- The application log: written from an item, from the task, and on its own;
  changed; removed by putting an item back.
- Every data file validated in CI, as now.
- The API: each new address, and the OpenAPI document checked against the
  schemas.
- "Copy the plan": the text for a made-up year, checked line by line.
- End to end: add two lawn areas, plan feedings, open a round, mark an item
  done with a setting, and see it in the log and on the nitrogen bar.

**Done** when the owner can enter both areas and their own program, see
the year laid out with dates that follow the soil, open a round in the shed
and read off amounts, water, dial figure and last setting, tick items off,
get an answer about two liquids, log a spot spray, and do all of it through
the API with a key.

**Left to the builder**

- Table and column names, and the shape of the Lawn services.
- Exact API addresses and field names.
- The layout of the round form and the product form.
- How the season strip is drawn.
- The drawings.
- Which South Carolina hardiness zones go on the first two grass entries.
- Checking every figure in the first product entries against its linked
  data sheet (5.5).

## 14. Calls made by the writer

For the owner to check while reading. Each is marked **(call)** above.

1. The app ships no ready-made program. The owner builds the rounds, and
   "Plan from a product" lays out what Clemson and the label can support
   (section 3).
2. Windows: 14 days for a dated round, 14 days either side of a soil
   milestone (7.1).
3. A round that follows another counts from that round's first fertilizer
   (7.1).
4. The watering step: less than a tenth of an inch in 21 days, resting 7,
   worded as "check the lawn" (7.2).
5. 4 to 6 weeks between feedings where a label gives no gap (7.3).
6. 1 gallon of water per 1,000 sq ft where a liquid's label gives none (8).
7. Stored figures and the API are metric; screens are US customary.
   Reference data keeps its source's units (11).
8. A third product form, dissolved, and figures by grass on a product
   (5.2).
9. When a pre-emergent's yearly maximum allows fewer than four
   applications: spring first, fall first, spring second, fall second (7.3).
10. A product can have several types, and carries the label's cautions
    (5.2).

The owner checked calls 1 to 4, 7 and 8 on 2027-01-01 and accepted them.
Calls 5, 6, 9 and 10 have not been put to the owner one by one.

Also decided by the writer, and easy to change: nitrogen limits come from
the two maintenance calendars, not the table in HGIC 1201; an entry the
household adds needs no source; an override that no longer fits is set
aside, not deleted; the field groups in 6.2; jobs are in the log beside
applications.

## 15. Decided by the owner

- The two grasses are in separate areas.
- The program is the whole year of lawn work: several products, jobs with
  no product, watering in a dry spell.
- Dates are a best case and follow what is done. The grass's limits win
  over that shifting.
- Both areas get the same round on the same day, with different
  post-emergents.
- Liquids go on with a hose-end dial sprayer.
- The five screens, and the season strip on This year.
- A round must show the equipment setting, so it need not be remembered.
- The app must answer whether two products can go down together and whether
  liquids can be mixed.
- The task engine is extended for this, not worked around.
- A product carries a link to its public data sheet.
- "Copy the plan" for now, and a chat with the owner's own AI model later.

## 16. Answered by the owner on 2027-01-01

- **Which products?** From thelawncarenut.com, Jonathan Green and the local
  Ace Hardware, where the owner buys Milorganite (5.2).
- **A data sheet link on each product**, so a plan can be sent to an AI
  model to look over (5.2, 11).
- **Agromonitoring?** It is the owner's soil temperature source today. "If
  a key is set, it should be the source used for soil temps." It is in the
  engine design, section 6.1.
- **The sketch on a phone:** "much better".
- **A source for fall pre-emergent:** "Find a source." Found: the
  University of Georgia's Bulletin 1394 (5.1).
- **Agromonitoring's terms:** "We're good."
- **The product data sheets:** looked up in the in-app browser, as the
  owner suggested (5.5).
- **A "Copy the plan as text" button?** "For now, we can do something like
  copy for manually doing this, but I want that added at some point", where
  "that" is the chat in section 17.

## 17. Recorded for the AI helper project

The owner described what they want from AI while reviewing this design. It
is not part of Lawn. It is written here, and in section 9 of the product
design, so the AI helper's own design starts from it.

- A way to link or add the owner's own AI model in Settings, and send to it
  directly.
- A chat inside the app.
- A chat can be started from the program screen, with the current plan
  already in front of the model.
- The kind of thing to ask: "my soil test said I need more X. Will the
  current plan help? What else should be added?"
- Soil test results can be entered in the app.
- The app puts what the model needs in front of it without being asked: the
  lawn areas, the common products, the soil test results, the current plan.
  In the owner's words, "So the LLM knows what it needs going in."
- The model helps in two ways: checking things over, and creating a plan.
- "A MCP would be great for letting it do things in the app": a server the
  model can call to act in the app, not only read from it.

What Lawn does toward it: the text "Copy the plan" produces is made by one
function, so that the chat can start from the same text. And everything
Lawn tracks is in the API, which is what such a server would be built on.

# 0001: Zone map data

Date: 2026-12-31. Status: accepted.

## Decision

The yard form's zone map is drawn from PRISM's 2023 Plant Hardiness Zone shapefiles, simplified and
committed as `static/geo/phz-2023.topo.json`.

## Terms, as read on 2026-12-31

At https://prism.oregonstate.edu/phzm/, the datasets "continue to be the property of Oregon State
University and are subject to OSU's terms of use". The terms at the bottom of that page say they
"may be freely reproduced and redistributed, subject to the following conditions":

1. "Both the USDA-ARS logo and OSU logo must be prominently displayed on any maps derived from the
   GIS datasets."
2. "The data may not be altered in any way unless (a) there is an explicit and prominently displayed
   disclaimer that the map is not the official USDA Plant Hardiness Zone Map, and (b) the USDA-ARS
   and OSU logos are eliminated."

At https://prism.oregonstate.edu/terms: all data "may be freely reproduced and distributed";
PRISM "retains rights to ownership of the data and information"; and when the data are used, a
description "should clearly and prominently state, at a minimum, our name, URL, and the date of
data access". The content comes with no warranty.

## What we do to meet them

We alter the data (simplify it), so condition 2 applies. Its part (b) removes the logos that
condition 1 would otherwise ask for. This is our reading of the two together. So:

- A disclaimer is shown under the map, and repeated in `static/geo/NOTICE.md`.
- No USDA-ARS or OSU logo is shown, and the USDA map's colours and styling are not copied.
- `NOTICE.md` gives PRISM's name, URL and the access date, and says the data is Oregon State
  University's and not covered by the repo's GPL-3.0 licence. The repo's licence does not need to
  change for this.

If the data were ever shipped unaltered, the logos would be required: do not do that without
revisiting this decision. If redistribution stops being allowed, ask the owner. Do not replace the
map with a typed field.

## Source files

`phzm_{us,ak,hi,pr}_zones_shp_2023.zip` from https://prism.oregonstate.edu/phzm/data/2023/.
`scripts/build-zone-map.ts` downloads and simplifies them.

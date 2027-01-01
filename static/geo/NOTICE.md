# Plant hardiness zone data

`phz-2023.topo.json` is made from the 2023 USDA Plant Hardiness Zone GIS datasets.

Source: PRISM Group, Oregon State University, https://prism.oregonstate.edu, accessed 31 Dec 2026.

**This is not the official USDA Plant Hardiness Zone Map.** The data has been altered: it has been
simplified (boundaries smoothed, small areas absorbed into their surroundings, only the zone name
kept). The official map is at https://planthardiness.ars.usda.gov.

The data is the property of Oregon State University and is used under the terms at
https://prism.oregonstate.edu/phzm/ and https://prism.oregonstate.edu/terms. It is **not** covered
by this repository's GPL-3.0 licence. It comes with no warranty.

It is rebuilt with `pnpm exec tsx scripts/build-zone-map.ts`.

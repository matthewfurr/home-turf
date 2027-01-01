// Builds static/geo/phz-2023.topo.json, the zone map the yard form draws, from PRISM's 2023
// shapefiles. Run it from the repo root:
//
//   pnpm exec tsx scripts/build-zone-map.ts
//
// Check the data's terms first (docs/decisions/0001-zone-map-data.md), and update the access date
// in static/geo/NOTICE.md and ZoneMap.svelte when the archives are downloaded again.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';

const source = 'https://prism.oregonstate.edu/phzm/data/2023';
const downloads = 'tmp/zone-map-data'; // Git-ignored.
// The name ends in .json so that the build precompresses it.
const output = 'static/geo/phz-2023.topo.json';

mkdirSync(downloads, { recursive: true });

const archives: string[] = [];
for (const region of ['us', 'ak', 'hi', 'pr']) {
	const name = `phzm_${region}_zones_shp_2023.zip`;
	const file = `${downloads}/${name}`;
	if (!existsSync(file)) {
		const response = await fetch(`${source}/${name}`);
		if (!response.ok) throw new Error(`${name}: ${response.status}`);
		writeFileSync(`${file}.part`, Buffer.from(await response.arrayBuffer()));
		renameSync(`${file}.part`, file);
	}
	archives.push(file);
}

// Boundaries are smoothed to about 2 km, which is under 2 pixels where the map opens. Specks of
// under 25 square km are absorbed by the zone around them.
execFileSync(
	'node_modules/.bin/mapshaper',
	[
		['-i', ...archives, 'combine-files'],
		['-merge-layers'],
		['-rename-layers', 'zones'],
		['-filter-fields', 'zone'],
		['-dissolve', 'zone'],
		['-simplify', 'weighted', 'interval=2000', 'keep-shapes'],
		['-explode'],
		['-filter', 'this.area >= 25e6'],
		['-dissolve', 'zone'],
		['-clean', 'gap-fill-area=25km2'],
		// A grid of under 1 km, which is what the data itself resolves.
		['-o', output, 'format=topojson', 'quantization=50000', 'force']
	].flat(),
	{ stdio: 'inherit' }
);

console.log(`${output}: ${(statSync(output).size / 1e6).toFixed(2)} MB`);

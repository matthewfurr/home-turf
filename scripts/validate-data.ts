// Checks every file under data/. Run it from the repo root: pnpm data:validate
import { readdirSync } from 'node:fs';
import { readDataDir, type FileProblem } from '../src/lib/server/catalog/files';
import { kinds } from '../src/lib/server/catalog/kinds';

const { entries, problems } = await readDataDir('data', kinds);

// Only here: the app does without a drawing rather than without the entry.
const drawings = new Set(readdirSync('static/art'));
const missing: FileProblem[] = entries.flatMap(({ kind, slug, data }) =>
	typeof data.art === 'string' && !drawings.has(`${data.art}.svg`)
		? [{ file: `${kind}/${slug}.yaml`, message: `art: there is no static/art/${data.art}.svg` }]
		: []
);

const all = [...problems, ...missing];
for (const { file, message } of all) console.error(`data/${file}: ${message}`);
console.log(`Entries read: ${entries.length}. Problems: ${all.length}.`);
if (all.length > 0) process.exitCode = 1;

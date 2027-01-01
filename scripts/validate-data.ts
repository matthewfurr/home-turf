// Checks every file under data/. Run it from the repo root: pnpm data:validate
import { readdirSync } from 'node:fs';
import { readDataDir, type FileProblem } from '../src/lib/server/catalog/files';
import { kinds, type KindRegistry } from '../src/lib/server/catalog/kinds';

/** Prints each problem, then a summary. Gives the exit code. */
export async function validateData(opts: {
	dataDir: string;
	artDir: string;
	registry: KindRegistry;
}): Promise<number> {
	const { entries, problems } = await readDataDir(opts.dataDir, opts.registry);

	// Only here: the app does without a drawing rather than without the entry.
	const drawings = new Set(readdirSync(opts.artDir));
	const missing: FileProblem[] = entries.flatMap(({ kind, slug, data }) =>
		typeof data.art === 'string' && !drawings.has(`${data.art}.svg`)
			? [
					{
						file: `${kind}/${slug}.yaml`,
						message: `art: there is no ${opts.artDir}/${data.art}.svg`
					}
				]
			: []
	);

	const all = [...problems, ...missing];
	for (const { file, message } of all) console.error(`${opts.dataDir}/${file}: ${message}`);
	console.log(`Entries read: ${entries.length}. Problems: ${all.length}.`);
	return all.length > 0 ? 1 : 0;
}

if (import.meta.main) {
	process.exitCode = await validateData({
		dataDir: 'data',
		artDir: 'static/art',
		registry: kinds
	});
}

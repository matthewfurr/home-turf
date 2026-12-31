// Reads `<dir>/<kind>/<slug>.yaml`. Runs outside SvelteKit too, for the validation script.
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import type { z } from 'zod';
import type { KindRegistry } from './kinds';

/** `file` is relative to the data folder. A folder that cannot be read is named the same way. */
export type FileProblem = { file: string; message: string };

type FileEntry = { kind: string; slug: string; data: Record<string, unknown> };

/**
 * Why a value cannot be stored, if it cannot: Postgres takes no NUL character and no half of a
 * surrogate pair, and JSON takes nothing that contains itself.
 */
export function unstorable(value: unknown): string | undefined {
	let badText = false;
	const isBad = (text: string) => text.includes('\0') || !text.isWellFormed();
	try {
		JSON.stringify(value, (key, child: unknown) => {
			badText ||= isBad(key) || (typeof child === 'string' && isBad(child));
			return child;
		});
	} catch {
		return 'Holds a value that cannot be stored.';
	}
	return badText ? 'Text cannot hold a NUL character or an unpaired surrogate.' : undefined;
}

/** A field per line would break the one line each problem gets. */
function describe(error: z.ZodError): string {
	return error.issues
		.map((issue) => `${issue.path.join('.') || 'entry'}: ${issue.message}`)
		.join('; ');
}

function reason(error: unknown): string {
	return (error instanceof Error ? error.message : String(error)).split('\n')[0];
}

/** The names in a folder, hidden ones aside, in a fixed order. A missing folder has none. */
async function list(dir: string): Promise<string[]> {
	try {
		return (await readdir(dir)).filter((name) => !name.startsWith('.')).sort();
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
		throw error;
	}
}

async function readEntry(file: string, slug: string, schema: z.ZodType) {
	const raw: unknown = parse(await readFile(file, 'utf8'), { logLevel: 'error' });
	const problem = unstorable(raw);
	if (problem) throw new Error(problem);
	const result = schema.safeParse(raw);
	if (!result.success) throw new Error(describe(result.error));
	const data = result.data as Record<string, unknown>;
	if (data.slug !== slug) throw new Error(`slug: must be "${slug}", the name of the file`);
	return data;
}

export async function readDataDir(
	dir: string,
	registry: KindRegistry
): Promise<{ entries: FileEntry[]; problems: FileProblem[] }> {
	const entries: FileEntry[] = [];
	const problems: FileProblem[] = [];
	const report = (file: string, message: string) => problems.push({ file, message });

	let folders: string[] = [];
	try {
		folders = await list(dir);
	} catch (error) {
		report('.', reason(error));
	}

	for (const kind of folders) {
		let names: string[];
		try {
			if (!(await stat(path.join(dir, kind))).isDirectory()) {
				// Notes such as the README may sit beside the folders. An entry may not.
				if (/\.ya?ml$/.test(kind)) report(kind, 'An entry belongs in a folder named for its kind.');
				continue;
			}
			names = await list(path.join(dir, kind));
		} catch (error) {
			report(kind, reason(error));
			continue;
		}

		const schema = Object.hasOwn(registry, kind) ? registry[kind] : undefined;
		for (const name of names) {
			const file = `${kind}/${name}`;
			if (!schema) report(file, `There is no kind of data called "${kind}".`);
			else if (!name.endsWith('.yaml')) report(file, 'An entry is a file ending in .yaml.');
			else {
				const slug = name.slice(0, -'.yaml'.length);
				try {
					entries.push({ kind, slug, data: await readEntry(path.join(dir, file), slug, schema) });
				} catch (error) {
					report(file, reason(error));
				}
			}
		}
	}

	return { entries, problems };
}

// Reads `<dir>/<kind>/<slug>.yaml`. Runs outside SvelteKit too, for the validation script.
import type { Dirent } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import type { z } from 'zod';
import { unstorable } from '../../schemas/text';
import { kindSchema, type KindRegistry } from './kinds';

/** `file` is relative to the data folder. A folder that cannot be read is named the same way. */
export type FileProblem = { file: string; message: string };

type FileEntry = { kind: string; slug: string; data: Record<string, unknown> };

/** A field per line would break the one line each problem gets. */
function describe(error: z.ZodError): string {
	return error.issues
		.map((issue) => `${issue.path.join('.') || 'entry'}: ${issue.message}`)
		.join('; ');
}

function reason(error: unknown): string {
	return (error instanceof Error ? error.message : String(error)).split('\n')[0];
}

/** What is in a folder, hidden files aside, in a fixed order. A missing folder has nothing. */
async function list(dir: string): Promise<Dirent[]> {
	try {
		const found = await readdir(dir, { withFileTypes: true });
		return found
			.filter((item) => !item.name.startsWith('.'))
			.sort((a, b) => (a.name < b.name ? -1 : 1));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
		throw error;
	}
}

// A link could lead anywhere, outside the data folder included.
const LINK = 'A link is not followed. Put the file or folder itself here.';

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

/**
 * As `readDataDir`, and also what is there but could not be used: a kind (`sample`), an entry
 * (`sample/alpha`), or `.` for everything.
 */
export async function scanDataDir(
	dir: string,
	registry: KindRegistry
): Promise<{ entries: FileEntry[]; problems: FileProblem[]; unread: Set<string> }> {
	const entries: FileEntry[] = [];
	const problems: FileProblem[] = [];
	const unread = new Set<string>();
	const report = (file: string, message: string, keeps?: string) => {
		problems.push({ file, message });
		if (keeps) unread.add(keeps);
	};

	let folders: Dirent[] = [];
	try {
		folders = await list(dir);
	} catch (error) {
		report('.', reason(error), '.');
	}

	for (const folder of folders) {
		const kind = folder.name;
		// Notes for contributors sit beside the folders.
		if (kind === 'README.md') continue;
		if (folder.isSymbolicLink()) {
			report(kind, LINK, kind);
			continue;
		}
		if (!folder.isDirectory()) {
			// Not a kind, so it holds back nothing.
			report(kind, 'Only the folders of kinds and README.md belong here.');
			continue;
		}

		let files: Dirent[];
		let schema: z.ZodType | undefined;
		let refusal = `There is no kind of data called "${kind}".`;
		try {
			files = await list(path.join(dir, kind));
		} catch (error) {
			report(kind, reason(error), kind);
			continue;
		}
		try {
			schema = kindSchema(registry, kind);
		} catch (error) {
			refusal = reason(error);
		}

		for (const item of files) {
			const file = `${kind}/${item.name}`;
			const slug = item.name.replace(/\.ya?ml$/, '');
			const keeps = `${kind}/${slug}`;
			if (item.isSymbolicLink()) report(file, LINK, keeps);
			else if (!schema) report(file, refusal, keeps);
			else if (!item.isFile() || !item.name.endsWith('.yaml')) {
				report(file, 'An entry is a file ending in .yaml.', keeps);
			} else {
				try {
					entries.push({ kind, slug, data: await readEntry(path.join(dir, file), slug, schema) });
				} catch (error) {
					report(file, reason(error), keeps);
				}
			}
		}
	}

	return { entries, problems, unread };
}

export async function readDataDir(
	dir: string,
	registry: KindRegistry
): Promise<{ entries: FileEntry[]; problems: FileProblem[] }> {
	const { entries, problems } = await scanDataDir(dir, registry);
	return { entries, problems };
}

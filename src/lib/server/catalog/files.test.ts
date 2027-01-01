import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { registry } from '../testing/fixtures/data/sample-kind';
import { z } from 'zod';
import { baseEntry } from './kinds';
import { readDataDir } from './files';

const fixtures = path.resolve(import.meta.dirname, '../testing/fixtures/data');
const source = 'sources:\n  - title: Example source\n    url: https://example.com/a\n';

let dir: string;
beforeEach(async () => {
	dir = await mkdtemp(path.join(tmpdir(), 'ht-data-'));
});
afterEach(async () => {
	await rm(dir, { recursive: true, force: true });
});

async function write(file: string, text: string): Promise<void> {
	await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
	await writeFile(path.join(dir, file), text);
}

describe('readDataDir', () => {
	it('reads each file as one entry of its folder’s kind', async () => {
		const result = await readDataDir(path.join(fixtures, 'good'), registry);
		expect(result.problems).toEqual([]);
		expect(result.entries).toEqual([
			{
				kind: 'sample',
				slug: 'alpha',
				data: {
					slug: 'alpha',
					name: 'Alpha',
					rate: 10,
					sources: [{ title: 'Example source', url: 'https://example.com/alpha' }]
				}
			},
			expect.objectContaining({ kind: 'sample', slug: 'beta' })
		]);
	});

	it('reports each bad file by name and takes nothing from it', async () => {
		const { entries, problems } = await readDataDir(path.join(fixtures, 'bad'), registry);
		expect(entries).toEqual([]);
		expect(problems.map((p) => p.file)).toEqual([
			'mystery/alpha.yaml',
			'sample/broken.yaml',
			'sample/no-sources.yaml',
			'sample/wrong-name.yaml'
		]);
		const messages = problems.map((p) => p.message);
		expect(messages[0]).toContain('mystery');
		expect(messages[2]).toContain('sources');
		expect(messages[3]).toContain('slug');
		for (const message of messages) expect(message).not.toContain('\n');
	});

	it('finds nothing in an empty or missing folder', async () => {
		const nothing = { entries: [], problems: [] };
		expect(await readDataDir(dir, registry)).toEqual(nothing);
		expect(await readDataDir(path.join(dir, 'absent'), registry)).toEqual(nothing);
	});

	it('passes over notes and hidden files', async () => {
		await write('README.md', '# Data');
		await write('.gitkeep', '');
		await write('sample/.DS_Store', 'x');
		expect(await readDataDir(dir, registry)).toEqual({ entries: [], problems: [] });
	});

	it('reports a file that would otherwise be silently left out', async () => {
		await write('stray.yaml', 'slug: stray\n');
		await write('sample/alpha.yml', 'slug: alpha\n');
		await write('sample/nested/beta.yaml', 'slug: beta\n');
		const { entries, problems } = await readDataDir(dir, registry);
		expect(entries).toEqual([]);
		expect(problems.map((p) => p.file)).toEqual([
			'sample/alpha.yml',
			'sample/nested',
			'stray.yaml'
		]);
	});

	it('reports text the database cannot hold, and a value that contains itself', async () => {
		await write('sample/nul.yaml', `slug: nul\nname: "a\\0b"\nrate: 1\n${source}`);
		await write('sample/half.yaml', `slug: half\nname: "a\\ud800"\nrate: 1\n${source}`);
		await write('sample/loop.yaml', `slug: loop\nname: Loop\nrate: 1\nx: &x [*x]\n${source}`);
		const { entries, problems } = await readDataDir(dir, registry);
		expect(entries).toEqual([]);
		expect(problems.map((p) => p.file)).toEqual([
			'sample/half.yaml',
			'sample/loop.yaml',
			'sample/nul.yaml'
		]);
	});

	it('takes only a web address for a source link', async () => {
		const refused = [
			'javascript:alert(1)',
			'data:text/html,x',
			'ftp://example.com/x',
			'//example.com'
		];
		const entry = (slug: string, url: string) =>
			`slug: ${slug}\nname: A\nrate: 1\nsources:\n  - title: T\n    url: '${url}'\n`;
		for (const [i, url] of refused.entries()) {
			await write(`sample/bad-${i}.yaml`, entry(`bad-${i}`, url));
		}
		await write('sample/good.yaml', entry('good', 'https://hgic.clemson.edu/factsheet/camellia/'));

		const { entries, problems } = await readDataDir(dir, registry);
		expect(entries.map((e) => e.slug)).toEqual(['good']);
		expect(problems.length).toBe(refused.length);
		for (const problem of problems) expect(problem.message).toContain('sources.0.url');
	});

	it('reports a field it does not know, by name', async () => {
		const base = 'name: A\nrate: 1\n';
		await write('sample/typo.yaml', `slug: typo\n${base}${source.replace('sources', 'sorces')}`);
		await write('sample/extra.yaml', `slug: extra\n${base}notez: x\n${source}`);
		await write('sample/inner.yaml', `slug: inner\n${base}${source}    titel: x\n`);

		const { entries, problems } = await readDataDir(dir, registry);
		expect(entries).toEqual([]);
		expect(problems.map((p) => p.file)).toEqual([
			'sample/extra.yaml',
			'sample/inner.yaml',
			'sample/typo.yaml'
		]);
		expect(problems[0].message).toContain('notez');
		expect(problems[1].message).toContain('titel');
		expect(problems[2].message).toContain('sorces');
	});

	it('takes nothing for a kind that is not strict, and says where', async () => {
		const loose = { sample: baseEntry.extend({ extra: z.object({}).optional() }) };
		const { entries, problems } = await readDataDir(path.join(fixtures, 'good'), loose);
		expect(entries).toEqual([]);
		expect(problems.map((p) => p.file)).toEqual(['sample/alpha.yaml', 'sample/beta.yaml']);
		expect(problems[0].message).toContain('not strict at extra');
	});

	it('reports every file beside the kind folders but the README', async () => {
		await write('README.md', '# Data');
		await write('.DS_Store', 'x');
		await write('notes.txt', 'x');
		await write('sample', 'x');
		const { problems } = await readDataDir(dir, registry);
		expect(problems.map((p) => p.file)).toEqual(['notes.txt', 'sample']);
	});

	it('does not follow a link, to a folder or to a file', async () => {
		const outside = path.join(fixtures, 'good', 'sample');
		await write('sample/.gitkeep', '');
		await symlink(outside, path.join(dir, 'linked'));
		await symlink(path.join(outside, 'alpha.yaml'), path.join(dir, 'sample/alpha.yaml'));
		const { entries, problems } = await readDataDir(dir, registry);
		expect(entries).toEqual([]);
		expect(problems.map((p) => p.file)).toEqual(['linked', 'sample/alpha.yaml']);
		for (const problem of problems) expect(problem.message).toContain('link');
	});
});

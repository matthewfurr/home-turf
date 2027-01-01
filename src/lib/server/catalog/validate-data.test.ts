import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../../../..');
const tsx = path.join(root, 'node_modules/.bin/tsx');
const script = path.join(root, 'scripts/validate-data.ts');

// The script runs in its own process, as in CI, for its real output and exit code.
describe('validate-data', () => {
	it('reports a drawing that is not there, and exits 1', () => {
		// No real kind exists yet, so the script's check is run with the test one.
		const run = `
			import { validateData } from './scripts/validate-data';
			import { registry } from './src/lib/server/testing/fixtures/data/sample-kind';
			process.exitCode = await validateData({
				dataDir: 'src/lib/server/testing/fixtures/data/art',
				artDir: 'static/art',
				registry
			});
		`;
		const result = spawnSync(tsx, ['--input-type=module', '-e', run], {
			cwd: root,
			encoding: 'utf8'
		});
		expect(result.stderr).toBe(
			'src/lib/server/testing/fixtures/data/art/sample/beta.yaml: art: there is no static/art/no-such-drawing.svg\n'
		);
		expect(result.status).toBe(1);
		expect(result.stdout).toContain('Entries read: 2. Problems: 1.');
	});

	it('checks data/ where it is run from', async () => {
		const dir = await mkdtemp(path.join(tmpdir(), 'ht-validate-'));
		try {
			await mkdir(path.join(dir, 'data'));
			await mkdir(path.join(dir, 'static/art'), { recursive: true });
			await writeFile(path.join(dir, 'data/stray.yaml'), 'slug: stray\n');
			const result = spawnSync(tsx, [script], { cwd: dir, encoding: 'utf8' });
			expect(result.stderr).toContain('data/stray.yaml: ');
			expect(result.status).toBe(1);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});

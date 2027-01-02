import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { openapiDocument } from './openapi';

const routes = path.resolve(import.meta.dirname, '../../../routes/api/v1');
const methods = ['get', 'post', 'put', 'patch', 'delete'];

/** "GET /api/v1/tasks/{id}" for every method every route file exports. */
function served(): string[] {
	return readdirSync(routes, { recursive: true, encoding: 'utf8' })
		.filter((file) => path.basename(file) === '+server.ts')
		.flatMap((file) => {
			const source = readFileSync(path.join(routes, file), 'utf8');
			const dir = path.dirname(file).split(path.sep).join('/');
			const address = `/api/v1/${dir.replace(/\[(\w+)\]/g, '{$1}')}`;
			const found = [...source.matchAll(/^export (?:const|async function|function) (\w+)/gm)].map(
				([, name]) => name
			);
			// A handler exported another way would escape the comparison.
			expect(source, file).not.toMatch(/^export \{|^export \*/m);
			expect(found, file).not.toEqual([]);
			return found.map((name) => `${name} ${address}`);
		})
		.sort();
}

const document = openapiDocument();

function documented(): string[] {
	return Object.entries(document.paths)
		.flatMap(([address, item]) =>
			Object.keys(item)
				.filter((key) => methods.includes(key))
				.map((method) => `${method.toUpperCase()} ${address}`)
		)
		.sort();
}

describe('the OpenAPI document', () => {
	test('names exactly the paths and methods the route files serve', () => {
		expect(documented()).toEqual(served());
		expect(documented().length).toBeGreaterThan(20);
	});

	test('names nothing to do with accounts, invites or keys', () => {
		for (const address of Object.keys(document.paths)) {
			expect(address).not.toMatch(/account|invite|key|user|member|auth/i);
		}
	});

	test('asks for a bearer key everywhere but on itself', () => {
		expect(document.openapi).toBe('3.1.0');
		expect(document.components.securitySchemes.bearer).toEqual({ type: 'http', scheme: 'bearer' });
		expect(document.security).toEqual([{ bearer: [] }]);
		for (const [address, item] of Object.entries(document.paths)) {
			for (const operation of Object.values(item)) {
				const open = (operation as { security?: unknown[] }).security?.length === 0;
				expect(open, address).toBe(address === '/api/v1/openapi.json');
			}
		}
	});

	test('takes its request bodies from the shared schemas', () => {
		const body = document.paths['/api/v1/tasks'].post.requestBody!.content['application/json'];
		expect(body.schema).toMatchObject({
			type: 'object',
			required: ['title'],
			properties: {
				title: { type: 'string', maxLength: 120 },
				dueStart: { type: 'string', format: 'date' }
			}
		});
		const yard = document.paths['/api/v1/yard'].put.requestBody!.content['application/json'];
		expect(yard.schema.properties).toHaveProperty('latitude');
	});

	test('says what the units and dates are, and what an error looks like', () => {
		expect(document.info.description).toMatch(/Celsius/);
		expect(document.info.description).toMatch(/time zone/);
		expect(document.info.description).toMatch(/Content-Type: application\/json/);
		const soil = JSON.stringify(document.paths['/api/v1/soil-readings'].get);
		expect(soil).toMatch(/degrees Celsius/);
		expect(document.paths['/api/v1/rain-readings']).toHaveProperty('get');
		const rain = JSON.stringify(document.paths['/api/v1/rain-readings']?.get);
		expect(rain).toMatch(/millimeters/);
		expect(document.components.schemas.Error).toMatchObject({
			properties: { error: { required: ['code', 'message'] } }
		});
	});

	test('tells a client what a change has to send, and how it can be refused', () => {
		for (const [address, item] of Object.entries(document.paths)) {
			for (const [method, operation] of Object.entries(item)) {
				const name = `${method} ${address}`;
				const changes = method !== 'get';
				expect('403' in operation.responses, name).toBe(changes);
				expect('413' in operation.responses, name).toBe(changes);
				// A body, if only an optional one, so that a client sends Content-Type.
				expect(Boolean(operation.requestBody?.content['application/json']), name).toBe(changes);
			}
		}
		for (const address of ['skip', 'reopen', 'done']) {
			const { requestBody } = document.paths[`/api/v1/tasks/{id}/${address}`].post;
			expect(requestBody?.required, address).toBe(false);
		}
		expect(document.paths['/api/v1/tasks/{id}'].delete.requestBody?.required).toBe(false);
		expect(document.paths['/api/v1/tasks'].get.responses).toHaveProperty('503');
		expect(document.info.description).toMatch(/308/);
	});

	test('describes programs, runs, lines and choices', () => {
		const expected: Record<string, string[]> = {
			'/programs': ['get'],
			'/programs/{id}': ['get'],
			'/programs/{id}/steps': ['post'],
			'/program-steps/{id}': ['patch', 'delete'],
			'/program-steps/{id}/items': ['post'],
			'/program-items/{id}': ['patch', 'delete'],
			'/programs/{id}/runs/{season}': ['get'],
			'/lines/{id}': ['patch'],
			'/programs/{id}/choices': ['post'],
			'/programs/{id}/choices/take-back': ['post']
		};
		for (const action of ['done', 'skip', 'put-back']) {
			expected[`/lines/{id}/${action}`] = ['post'];
			expected[`/occurrences/{id}/items/{itemId}/${action}`] = ['post'];
		}
		for (const [address, wanted] of Object.entries(expected)) {
			const item = document.paths[`/api/v1${address}`];
			expect(Object.keys(item ?? {}).sort(), address).toEqual([...wanted].sort());
			// Every name in the address is a parameter of each method.
			const names = [...address.matchAll(/\{(\w+)\}/g)].map(([, name]) => name);
			for (const operation of Object.values(item)) {
				const parameters = (operation.parameters ?? []) as { name: string; in: string }[];
				expect(
					parameters.filter((each) => each.in === 'path').map((each) => each.name),
					address
				).toEqual(names);
			}
		}
		expect(document.paths['/api/v1/programs'].get.summary).toMatch(/made by its module/);
	});

	test('takes the bodies of programs, lines and choices from the route schemas', () => {
		const body = (address: string, method: string) =>
			document.paths[`/api/v1${address}`][method].requestBody!;
		const schema = (address: string, method: string) =>
			body(address, method).content['application/json'].schema;

		expect(schema('/programs/{id}/steps', 'post').required).toEqual(['trigger']);
		expect(schema('/program-steps/{id}', 'patch').properties).toHaveProperty('trigger');
		expect(schema('/program-steps/{id}/items', 'post').required).toEqual(['payload']);
		expect(schema('/program-items/{id}', 'patch').properties).toHaveProperty('payload');
		expect(schema('/lines/{id}', 'patch').properties).toHaveProperty('on');
		expect(body('/lines/{id}', 'patch').required).toBe(true);
		for (const address of ['/lines/{id}/done', '/occurrences/{id}/items/{itemId}/done']) {
			expect(schema(address, 'post').properties, address).toHaveProperty('details');
			expect(body(address, 'post').required, address).toBe(false);
		}
		for (const address of ['/programs/{id}/choices', '/programs/{id}/choices/take-back']) {
			expect(schema(address, 'post').required, address).toEqual(['itemId', 'ruleKey', 'subject']);
		}
	});

	test('says which step a task stands for', () => {
		for (const address of ['/api/v1/tasks', '/api/v1/tasks/{id}']) {
			expect(JSON.stringify(document.paths[address].get.responses), address).toContain(
				'"occurrence"'
			);
		}
	});

	test('does not offer a caller the say on where a task came from', () => {
		const body = document.paths['/api/v1/tasks'].post.requestBody!.content['application/json'];
		expect(body.schema.properties).not.toHaveProperty('origin');
	});
});

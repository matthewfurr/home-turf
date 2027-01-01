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

	test('does not offer a caller the say on where a task came from', () => {
		const body = document.paths['/api/v1/tasks'].post.requestBody!.content['application/json'];
		expect(body.schema.properties).not.toHaveProperty('origin');
	});
});

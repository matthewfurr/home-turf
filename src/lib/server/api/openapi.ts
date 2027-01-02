/** The OpenAPI description of `/api/v1`, made from the schemas the routes check requests with. */
import { z } from 'zod';
import { areaInput, areaPatch } from '../../schemas/areas';
import { choiceInput } from '../../schemas/choices';
import { plainDate } from '../../schemas/dates';
import {
	confirmation,
	eventInput,
	eventListQuery,
	eventPatch,
	unconfirmation
} from '../../schemas/events';
import { lineCorrection, lineDone } from '../../schemas/lines';
import { DEFAULT_LIMIT, MAX_LIMIT } from '../../schemas/page';
import {
	itemInput,
	itemPatch,
	programListQuery,
	stepInput,
	stepPatch
} from '../../schemas/programs';
import { rainListQuery } from '../../schemas/rain';
import { soilListQuery } from '../../schemas/soil';
import {
	completion,
	logListQuery,
	taskListQuery,
	taskPatch,
	taskRequest,
	taskWindow
} from '../../schemas/tasks';
import { yardInput } from '../../schemas/yard';
import { API_KEY_REQUESTS_PER_MINUTE } from '../auth/core';

type JsonSchema = Record<string, unknown> & {
	properties?: Record<string, JsonSchema>;
	required?: string[];
};
type Content = { content: { 'application/json': { schema: JsonSchema } } };
type Operation = {
	summary: string;
	security?: [];
	parameters?: unknown[];
	requestBody?: Content & { required: boolean; description?: string };
	responses: Record<string, unknown>;
};

const description = `Everything Home Turf keeps about the yard. Make a key in Settings, then send it as
"Authorization: Bearer <key>". A key can read and change everything here, and cannot manage
accounts, invites or keys.

Every POST, PUT, PATCH and DELETE must send "Content-Type: application/json", with a body or
without one; otherwise it is refused with a plain-text 403 before it is read.

An address with a trailing slash is answered with a 308 to the one without.

Dates are YYYY-MM-DD in the yard's time zone. Temperatures are in degrees Celsius, and rainfall in millimeters.

A success is { "data": ... } and a failure { "error": { "code", "message", "fields"? } }.
Each key may make ${API_KEY_REQUESTS_PER_MINUTE} requests a minute.`;

function jsonSchema(schema: z.ZodType): JsonSchema {
	const made = z.toJSONSchema(schema, {
		io: 'input',
		unrepresentable: 'any',
		override: ({ zodSchema, jsonSchema }) => {
			if ((zodSchema as unknown) === plainDate) jsonSchema.format = 'date';
		}
	}) as JsonSchema;
	delete made.$schema;
	return made;
}

const content = (schema: JsonSchema): Content => ({
	content: { 'application/json': { schema } }
});

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

const errors = {
	'401': 'No key, or one that is unknown or revoked.',
	'404': 'There is no such thing.',
	'409': 'It is not in a state for that.',
	'422': 'What was sent does not fit; `fields` says where.',
	'429': 'This key has used up its requests for the minute.',
	'503': 'The key cannot be checked just now. Try again; the key is not at fault.'
};

/** What only a request that changes something can meet. */
const changeErrors = {
	'403': {
		description: 'Sent without "Content-Type: application/json".',
		content: { 'text/plain': { schema: { type: 'string' } } }
	},
	'413': { description: 'The body is too large.', ...content(ref('Error')) }
};

function responses(status: 200 | 201, data: JsonSchema = {}) {
	return {
		[status]: {
			description: 'Done.',
			...content({ type: 'object', required: ['data'], properties: { data } })
		},
		...Object.fromEntries(
			Object.entries(errors).map(([code, text]) => [
				code,
				{ description: text, ...content(ref('Error')) }
			])
		)
	};
}

function pathParameter(name: string) {
	return { name, in: 'path', required: true, schema: { type: 'string' } };
}

/** The parameters a list takes, from the schema its route reads the query string with. */
function queryParameters(schema: z.ZodType) {
	const { properties = {}, required = [] } = jsonSchema(schema);
	const counts: Record<string, JsonSchema> = {
		limit: { type: 'integer', minimum: 1, maximum: MAX_LIMIT, default: DEFAULT_LIMIT },
		offset: { type: 'integer', minimum: 0, default: 0 }
	};
	return Object.entries(properties).map(([name, property]) => ({
		name,
		in: 'query',
		// `limit` and `offset` have defaults, so they are never required.
		required: !(name in counts) && required.includes(name),
		schema: counts[name] ?? property
	}));
}

type Options = {
	body?: z.ZodType;
	/** The body may be left out. */
	optional?: boolean;
	note?: string;
	query?: z.ZodType;
	status?: 201;
	data?: JsonSchema;
};

function operation(summary: string, options: Options = {}): Operation {
	const { body, optional = false, note, query, status = 200, data } = options;
	return {
		summary,
		...(query && { parameters: queryParameters(query) }),
		...(body && {
			requestBody: {
				required: !optional,
				...(note && { description: note }),
				...content(jsonSchema(body))
			}
		}),
		responses: responses(status, data)
	};
}

/**
 * Says of every operation that changes something how it can be refused, and gives the ones that take
 * nothing an empty body that may be left out, so that a client still says it is sending JSON.
 */
function describeChanges(paths: Record<string, Record<string, Operation>>) {
	for (const item of Object.values(paths)) {
		for (const [method, each] of Object.entries(item)) {
			if (method === 'get') continue;
			Object.assign(each.responses, changeErrors);
			each.requestBody ??= { required: false, ...content({ type: 'object' }) };
		}
	}
}

/** An address with names in braces in it, and the parameters for them on each of its methods. */
function withParameters(
	parameters: unknown[],
	item: Record<string, Operation>
): Record<string, Operation> {
	for (const each of Object.values(item)) each.parameters = parameters;
	return item;
}

const byId = (item: Record<string, Operation>) => withParameters([pathParameter('id')], item);

const season = {
	name: 'season',
	in: 'path',
	required: true,
	schema: { type: 'integer', minimum: 1900, maximum: 2200 }
};

const taskData: JsonSchema = {
	type: 'object',
	properties: {
		occurrence: {
			type: ['object', 'null'],
			description: "The program step a task stands for. Null for a task that is no step's.",
			properties: {
				id: { type: 'string' },
				programId: { type: 'string' },
				season: { type: 'integer' },
				stepId: { type: 'string' },
				linesDone: { type: 'integer', description: 'Lines that are left out are not counted.' },
				linesTotal: { type: 'integer', description: 'Lines that are left out are not counted.' },
				href: { type: 'string', description: "The module's page for it." }
			}
		}
	}
};

const runAfter = 'Answers with the run as it now stands.';

/** Marking done, skipping and putting back, for an address that names one line or an item's lines. */
function lineActions(
	address: string,
	parameters: unknown[],
	what: string
): Record<string, Record<string, Operation>> {
	return {
		[`${address}/done`]: withParameters(parameters, {
			post: operation(`Mark ${what} done. ${runAfter}`, {
				body: lineDone,
				optional: true,
				note: 'Without a date, today where the yard is.'
			})
		}),
		[`${address}/skip`]: withParameters(parameters, {
			post: operation(`Skip ${what}. ${runAfter}`)
		}),
		[`${address}/put-back`]: withParameters(parameters, {
			post: operation(`Put ${what} back to do. ${runAfter}`)
		})
	};
}

const celsius = { type: 'number', description: 'In degrees Celsius.' };
const soilDays: JsonSchema = {
	type: 'array',
	description: 'Soil temperature by day, in degrees Celsius, the earliest first.',
	items: {
		type: 'object',
		required: ['date', 'meanC', 'minC', 'maxC', 'source'],
		properties: {
			date: { type: 'string', format: 'date' },
			meanC: celsius,
			minC: celsius,
			maxC: celsius,
			source: {
				type: 'string',
				enum: ['open-meteo', 'agromonitoring'],
				description: 'Which service the figure for the day came from.'
			}
		}
	}
};

const nullableDate = { type: ['string', 'null'], format: 'date' };
const eventData: JsonSchema = {
	type: 'object',
	properties: {
		id: { type: 'string' },
		kind: {
			type: 'string',
			enum: ['last_spring_frost', 'first_fall_frost', 'custom', 'milestone']
		},
		title: { type: 'string' },
		subjectType: { type: 'string', enum: ['yard', 'area'] },
		subjectId: { type: ['string', 'null'] },
		expectedStart: { type: 'string', format: 'date' },
		expectedEnd: { type: 'string', format: 'date' },
		actualStart: nullableDate,
		actualEnd: nullableDate,
		series: {
			type: 'string',
			description:
				'Which watched reading a milestone is for. A year has one of each. Empty otherwise.'
		},
		watch: {
			type: ['object', 'null'],
			description: 'The reading a milestone waits for. Null for other events.',
			properties: {
				measure: { type: 'string', description: 'Such as soil_temp or rain.' },
				direction: { type: 'string', enum: ['rises', 'falls'] },
				value: {
					type: 'number',
					description: 'In degrees Celsius for soil temperature, millimeters for rain.'
				}
			}
		},
		actualBy: {
			type: ['string', 'null'],
			enum: ['engine', 'hand', null],
			description: 'Who gave a milestone its actual date: the readings, or a person.'
		},
		expectedBy: {
			type: ['string', 'null'],
			enum: ['forecast', 'history', 'fallback', null],
			description: "What a milestone's expected date rests on."
		},
		fallback: {
			type: ['string', 'null'],
			description: 'The usual MM-DD of a milestone, used when no readings say. Null otherwise.'
		}
	}
};

const rainDays: JsonSchema = {
	type: 'array',
	description: 'Rainfall by day, in millimeters, the earliest first.',
	items: {
		type: 'object',
		required: ['date', 'totalMm'],
		properties: {
			date: { type: 'string', format: 'date' },
			totalMm: { type: 'number', description: 'In millimeters.' }
		}
	}
};

export function openapiDocument() {
	const paths: Record<string, Record<string, Operation>> = {
		'/api/v1/yard': {
			get: operation('The yard profile, or null before there is one.'),
			put: operation('Make or replace the yard profile.', { body: yardInput })
		},
		'/api/v1/areas': {
			get: operation('The areas in use.'),
			post: operation('Add an area.', { body: areaInput, status: 201 })
		},
		'/api/v1/areas/{id}': byId({
			get: operation('One area, archived or not.'),
			patch: operation('Change an area.', { body: areaPatch }),
			delete: operation('Archive an area.')
		}),
		'/api/v1/events': {
			get: operation('The events that overlap a range of days.', {
				query: eventListQuery,
				data: { type: 'array', items: eventData }
			}),
			post: operation('Add an event.', { body: eventInput, status: 201 })
		},
		'/api/v1/events/{id}': byId({
			get: operation('One event.', { data: eventData }),
			patch: operation('Change an event.', { body: eventPatch }),
			delete: operation('Delete an event.')
		}),
		'/api/v1/events/{id}/confirm': byId({
			post: operation('Record that an event started, finished or happened.', {
				body: confirmation,
				note: 'Without a date, today where the yard is.'
			})
		}),
		'/api/v1/events/{id}/unconfirm': byId({
			post: operation('Take a confirmation back.', { body: unconfirmation })
		}),
		'/api/v1/tasks': {
			get: operation('Tasks, the soonest due first.', {
				query: taskListQuery,
				data: { type: 'array', items: taskData }
			}),
			post: operation('Add a task.', {
				body: taskRequest,
				note: 'Give either dueStart and dueEnd, or an anchor to an event, not both.',
				status: 201
			})
		},
		'/api/v1/tasks/{id}': byId({
			get: operation('One task.', { data: taskData }),
			patch: operation('Change what a task says and where it is.', { body: taskPatch }),
			delete: operation('Delete a task. The log keeps what it says about it.')
		}),
		'/api/v1/tasks/{id}/done': byId({
			post: operation('Mark a task done.', { body: completion, optional: true })
		}),
		'/api/v1/tasks/{id}/skip': byId({ post: operation('Skip a task.') }),
		'/api/v1/tasks/{id}/reopen': byId({ post: operation('Put a task back to do.') }),
		'/api/v1/tasks/{id}/reschedule': byId({
			post: operation('Move a task by hand.', { body: taskWindow })
		}),
		'/api/v1/programs': {
			get: operation(
				'Programs, with their steps and items. A program is made by its module, not through the API.',
				{ query: programListQuery }
			)
		},
		'/api/v1/programs/{id}': byId({
			get: operation('One program, with its steps and items.')
		}),
		'/api/v1/programs/{id}/steps': byId({
			post: operation('Add a step to a program.', { body: stepInput, status: 201 })
		}),
		'/api/v1/program-steps/{id}': byId({
			patch: operation('Change or reorder a step.', { body: stepPatch }),
			delete: operation('Delete a step.')
		}),
		'/api/v1/program-steps/{id}/items': byId({
			post: operation('Add an item to a step.', {
				body: itemInput,
				note: "What `payload` holds is for the program's module to say.",
				status: 201
			})
		}),
		'/api/v1/program-items/{id}': byId({
			patch: operation('Change or reorder an item.', { body: itemPatch }),
			delete: operation('Delete an item.')
		}),
		'/api/v1/programs/{id}/runs/{season}': withParameters([pathParameter('id'), season], {
			get: operation(
				"A program's run for a season: every occurrence with its window, its best-case window, " +
					'why it is where it is, its items and their findings, and the totals.'
			)
		}),
		'/api/v1/lines/{id}': byId({
			patch: operation(`Correct a line that is done. ${runAfter}`, { body: lineCorrection })
		}),
		...lineActions('/api/v1/lines/{id}', [pathParameter('id')], 'a line'),
		...lineActions(
			'/api/v1/occurrences/{id}/items/{itemId}',
			[pathParameter('id'), pathParameter('itemId')],
			"an item's lines"
		),
		'/api/v1/programs/{id}/choices': byId({
			post: operation(
				"Keep an item against a rule. Answers with this year's run, or null if there is none.",
				{ body: choiceInput }
			)
		}),
		'/api/v1/programs/{id}/choices/take-back': byId({
			post: operation(
				"Take back a kept item. Answers with this year's run, or null if there is none.",
				{ body: choiceInput }
			)
		}),
		'/api/v1/log': {
			get: operation('What was done, the oldest first.', { query: logListQuery })
		},
		'/api/v1/soil-readings': {
			get: operation('Soil temperature, in degrees Celsius.', {
				query: soilListQuery,
				data: soilDays
			})
		},
		'/api/v1/rain-readings': {
			get: operation('Rainfall, in millimeters.', { query: rainListQuery, data: rainDays })
		},
		'/api/v1/openapi.json': {
			get: {
				summary: 'This document.',
				security: [],
				responses: { '200': { description: 'The OpenAPI document.' } }
			}
		}
	};

	describeChanges(paths);

	return {
		openapi: '3.1.0',
		info: { title: 'Home Turf API', version: '1', description },
		security: [{ bearer: [] }],
		paths,
		components: {
			securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
			schemas: {
				Error: {
					type: 'object',
					required: ['error'],
					properties: {
						error: {
							type: 'object',
							required: ['code', 'message'],
							properties: {
								code: { type: 'string' },
								message: { type: 'string' },
								fields: { type: 'object', additionalProperties: { type: 'string' } }
							}
						}
					}
				}
			}
		}
	};
}

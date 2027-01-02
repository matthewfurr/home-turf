import { describe, expect, test } from 'vitest';
import { baseEntry } from '../server/catalog/kinds';
import { newAccountSchema, signInSchema } from './accounts';
import { areaInput, areaPatch } from './areas';
import { confirmation, eventForm, eventInput, eventPatch, eventRange } from './events';
import { agroKeyInput } from './soil';
import { anchorForm, completion, logFilter, taskFilter, taskInput, taskPatch } from './tasks';
import { placeQuery, yardInput } from './yard';

/** The fields a schema refuses, for the rule about text the database cannot hold. */
function refused(schema: { safeParse(value: unknown): unknown }, value: unknown): string[] {
	const result = schema.safeParse(value) as {
		error?: { issues: Array<{ path: PropertyKey[]; message: string }> };
	};
	return (result.error?.issues ?? [])
		.filter(
			({ message }) => message === 'Text cannot hold a NUL character or an unpaired surrogate.'
		)
		.map(({ path }) => path.join('.'));
}

const account = { name: 'Sam', email: 'sam@example.com', password: 'correct horse' };
const yard = {
	name: 'Home',
	placeName: 'Columbia',
	latitude: 34,
	longitude: -81,
	timeZone: 'America/New_York',
	hardinessZone: '8b',
	lastSpringFrost: '03-20',
	firstFallFrost: '11-10'
};
const dates = { dueStart: '2027-03-15', dueEnd: '2027-03-15' };
const span = { expectedStart: '2027-03-15', expectedEnd: '2027-03-15' };

describe.each(['a\0b', 'a\ud800b'])('text such as %j', (bad) => {
	test('is refused by every schema that takes text or an id', () => {
		const cases: Array<[{ safeParse(value: unknown): unknown }, unknown, string]> = [
			[newAccountSchema, { ...account, name: bad }, 'name'],
			[newAccountSchema, { ...account, password: `${bad}longer` }, 'password'],
			[signInSchema, { ...account, password: bad }, 'password'],
			[areaInput, { name: bad, kind: 'bed' }, 'name'],
			[areaInput, { name: 'Bed', kind: 'bed', notes: bad }, 'notes'],
			[areaPatch, { notes: bad }, 'notes'],
			[eventInput, { title: bad, ...span }, 'title'],
			[eventInput, { title: 'x', subjectId: bad, ...span }, 'subjectId'],
			[eventPatch, { subjectId: bad }, 'subjectId'],
			[eventForm, { length: 'day', title: 'x', subjectId: bad, ...span }, 'subjectId'],
			[taskInput, { title: bad, ...dates }, 'title'],
			[taskInput, { title: 'x', notes: bad, ...dates }, 'notes'],
			[taskInput, { title: 'x', areaId: bad, ...dates }, 'areaId'],
			[taskInput, { title: 'x', sourceUrl: `https://example.com/${bad}`, ...dates }, 'sourceUrl'],
			[
				taskInput,
				{ title: 'x', anchor: { eventId: bad, edge: 'end', offsetDays: 0 } },
				'anchor.eventId'
			],
			[anchorForm, { eventId: bad, edge: 'end', offsetDays: '0', windowDays: '1' }, 'eventId'],
			[taskPatch, { title: bad }, 'title'],
			[completion, { details: { [bad]: 1 } }, 'details'],
			[completion, { details: { a: [{ b: bad }] } }, 'details'],
			[taskFilter, { areaId: bad }, 'areaId'],
			[logFilter, { taskId: bad }, 'taskId'],
			[placeQuery, bad, ''],
			[agroKeyInput, bad, ''],
			[yardInput, { ...yard, name: bad }, 'name'],
			[yardInput, { ...yard, placeName: bad }, 'placeName'],
			[baseEntry, { slug: 'a', name: bad, sources: [] }, 'name'],
			[
				baseEntry,
				{ slug: 'a', name: 'A', sources: [{ title: bad, url: 'https://example.com' }] },
				'sources.0.title'
			],
			[baseEntry, { slug: 'a', name: 'A', sources: [], zones: [bad] }, 'zones.0'],
			[baseEntry, { slug: 'a', name: 'A', sources: [], art: bad }, 'art']
		];
		for (const [schema, value, path] of cases) {
			expect(refused(schema, value), `${path} in ${JSON.stringify(value)}`).toContain(path);
		}
	});
});

test('text with characters beyond the first plane is kept', () => {
	expect(taskInput.parse({ title: 'Mow 🌱', ...dates }).title).toBe('Mow 🌱');
});

test('the other schemas have no free text', () => {
	expect(refused(confirmation, { edge: 'a\0' })).toEqual([]);
	expect(confirmation.safeParse({ edge: 'a\0' }).success).toBe(false);
	expect(eventRange.safeParse({ from: 'a\0', to: 'a\0' }).success).toBe(false);
});

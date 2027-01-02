import { eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Trigger } from '../../engine/types';
import {
	area,
	occurrence,
	occurrenceLine,
	program,
	programItem,
	programRun,
	programStep,
	task
} from '../db/schema';
import { setupTestDb } from '../testing/db';
import { testModule } from '../testing/engine-module';
import { archiveArea, createArea } from './areas';
import {
	addItem,
	addStep,
	afterProgramChanged,
	createProgram,
	deleteItem,
	deleteStep,
	getProgram,
	listPrograms,
	updateItem,
	updateStep
} from './programs';
import { layOutProgram, readRun } from './runs';

let t: Awaited<ReturnType<typeof setupTestDb>>;
const { registry } = testModule();

beforeAll(async () => {
	t = await setupTestDb();
});
beforeEach(async () => {
	await t.db.delete(occurrence);
	await t.db.delete(task);
	await t.db.delete(programRun);
	await t.db.delete(programItem);
	await t.db.delete(programStep);
	await t.db.delete(program);
	await t.db.delete(area);
});
afterAll(async () => {
	await t?.drop();
});

function date(on: string): Trigger {
	return { kind: 'date', on, windowDays: 7 };
}

function after(stepId: string, itemId?: string): Trigger {
	return { kind: 'after', stepId, itemId, minDays: 7, maxDays: 14 };
}

function lawn(name = 'Lawn') {
	return createProgram(t.ctx(), { module: 'test', name }, registry);
}

function step(programId: string, title: string, trigger: Trigger = date('03-01')) {
	return addStep(t.ctx(), programId, { title, trigger }, registry);
}

function item(stepId: string, label: string, position?: number) {
	return addItem(t.ctx(), stepId, { payload: { label, subjects: ['front'] }, position }, registry);
}

async function order(programId: string) {
	const { steps } = await getProgram(t.ctx(), programId);
	return steps.map((s) => [s.position, s.title]);
}

async function labels(programId: string) {
	const { steps } = await getProgram(t.ctx(), programId);
	return steps[0].items.map((i) => [i.position, (i.payload as { label: string }).label]);
}

describe('programs', () => {
	it('are about the whole yard unless told of an area', async () => {
		const made = await lawn();
		expect(made).toMatchObject({
			module: 'test',
			name: 'Lawn',
			subjectType: 'yard',
			subjectId: null,
			steps: []
		});
		expect(await getProgram(t.ctx(), made.id)).toEqual(made);

		const front = await createArea(t.ctx(), { name: 'Front', kind: 'lawn' });
		const about = await createProgram(
			t.ctx(),
			{ module: 'test', name: 'Front', subjectType: 'area', subjectId: front.id },
			registry
		);
		expect(about).toMatchObject({ subjectType: 'area', subjectId: front.id });
	});

	it('refuses a subject that does not fit', async () => {
		const front = await createArea(t.ctx(), { name: 'Front', kind: 'lawn' });
		const make = (subject: { subjectType?: 'yard' | 'area'; subjectId?: string }) =>
			createProgram(t.ctx(), { module: 'test', name: 'Lawn', ...subject }, registry);
		const refused = { code: 'invalid', fields: { subjectId: expect.any(String) as string } };

		await expect(make({ subjectId: front.id })).rejects.toMatchObject(refused);
		await expect(make({ subjectType: 'area' })).rejects.toMatchObject(refused);
		await archiveArea(t.ctx(), front.id);
		await expect(make({ subjectType: 'area', subjectId: front.id })).rejects.toMatchObject({
			code: 'invalid',
			fields: { subjectId: 'That area is archived.' }
		});
		expect(await listPrograms(t.ctx())).toEqual([]);
	});

	it('are listed by name, for one module if asked, without the archived', async () => {
		const b = await lawn('B');
		const a = await lawn('A');
		const gone = await lawn('C');
		await t.db.update(program).set({ archivedAt: t.ctx().now }).where(eq(program.id, gone.id));

		expect((await listPrograms(t.ctx())).map((p) => p.id)).toEqual([a.id, b.id]);
		expect(await listPrograms(t.ctx(), { module: 'test' })).toHaveLength(2);
		expect(await listPrograms(t.ctx(), { module: 'nope' })).toEqual([]);
	});

	it('refuses a module it does not know', async () => {
		for (const module of ['nope', 'constructor']) {
			await expect(
				createProgram(t.ctx(), { module, name: 'Lawn' }, registry)
			).rejects.toMatchObject({ code: 'not_found' });
		}
	});

	it('is not found by an id that names none', async () => {
		for (const id of ['nope', 'a\0b']) {
			await expect(getProgram(t.ctx(), id)).rejects.toMatchObject({ code: 'not_found' });
			await expect(step(id, 'x')).rejects.toMatchObject({ code: 'not_found' });
			await expect(item(id, 'x')).rejects.toMatchObject({ code: 'not_found' });
			await expect(deleteStep(t.ctx(), id)).rejects.toMatchObject({ code: 'not_found' });
			await expect(deleteItem(t.ctx(), id)).rejects.toMatchObject({ code: 'not_found' });
		}
	});
});

describe('steps', () => {
	it('are added in order, and an untitled one is given a name', async () => {
		const p = await lawn();
		await addStep(t.ctx(), p.id, { trigger: date('03-01') }, registry);
		await step(p.id, 'Second', date('04-01'));
		expect(await order(p.id)).toEqual([
			[1, 'Step 1'],
			[2, 'Second']
		]);
	});

	it('go where they are told, and the rest are renumbered', async () => {
		const p = await lawn();
		await step(p.id, 'A');
		await step(p.id, 'B');
		const c = await addStep(
			t.ctx(),
			p.id,
			{ title: 'C', trigger: date('02-01'), position: 1 },
			registry
		);
		expect(c.position).toBe(1);
		expect(await order(p.id)).toEqual([
			[1, 'C'],
			[2, 'A'],
			[3, 'B']
		]);

		const moved = await updateStep(t.ctx(), c.id, { position: 99 }, registry);
		expect(moved.position).toBe(3);
		expect(await order(p.id)).toEqual([
			[1, 'A'],
			[2, 'B'],
			[3, 'C']
		]);
	});

	it('left untitled are numbered by where they are now', async () => {
		const p = await lawn();
		const add = () => addStep(t.ctx(), p.id, { trigger: date('03-01') }, registry);
		const first = await add();
		const second = await add();
		const third = await add();

		const moved = await updateStep(t.ctx(), third.id, { position: 1 }, registry);
		expect(moved.title).toBe('Step 1');
		const { steps } = await getProgram(t.ctx(), p.id);
		expect(steps.map((s) => [s.id, s.title])).toEqual([
			[third.id, 'Step 1'],
			[first.id, 'Step 2'],
			[second.id, 'Step 3']
		]);
		const [listed] = await listPrograms(t.ctx());
		expect(listed.steps).toEqual(steps);
	});

	it('left untitled keep an empty title in the row, whatever else changes', async () => {
		const p = await lawn();
		const a = await step(p.id, 'A');
		await updateStep(t.ctx(), a.id, { title: '' }, registry);
		const changed = await updateStep(t.ctx(), a.id, { notes: 'Early' }, registry);
		expect(changed.title).toBe('Step 1');
		const [row] = await t.db.select().from(programStep).where(eq(programStep.id, a.id));
		expect(row).toMatchObject({ title: '', notes: 'Early' });
	});

	it('keep a title they were given through a move', async () => {
		const p = await lawn();
		await step(p.id, 'A');
		const b = await step(p.id, 'Step 9');
		const moved = await updateStep(t.ctx(), b.id, { position: 1 }, registry);
		expect(moved.title).toBe('Step 9');
		expect(await order(p.id)).toEqual([
			[1, 'Step 9'],
			[2, 'A']
		]);
	});

	it('left untitled are named by their place before the change in a refusal', async () => {
		const p = await lawn();
		const a = await step(p.id, 'A');
		const untitled = await addStep(t.ctx(), p.id, { trigger: after(a.id) }, registry);
		const conflict = {
			code: 'conflict',
			message: '“Step 2” counts from this one. Change that first.'
		};
		await expect(deleteStep(t.ctx(), a.id)).rejects.toMatchObject(conflict);
		// Moving A past it would make it the first step.
		await expect(updateStep(t.ctx(), a.id, { position: 2 }, registry)).rejects.toMatchObject(
			conflict
		);
		const ofA = await item(a.id, 'a');
		await updateStep(t.ctx(), untitled.id, { trigger: after(a.id, ofA.id) }, registry);
		await expect(deleteItem(t.ctx(), ofA.id)).rejects.toMatchObject(conflict);
	});

	it('added at once take a place each', async () => {
		const p = await lawn();
		let both!: Promise<Awaited<ReturnType<typeof step>>[]>;
		// Holding the program until both are under way makes sure that they overlap.
		await t.db.transaction(async (tx) => {
			await tx.select().from(program).where(eq(program.id, p.id)).for('update');
			both = Promise.all([step(p.id, 'A'), step(p.id, 'B')]);
			await new Promise((resolve) => setTimeout(resolve, 200));
		});

		expect((await both).map((s) => s.position).sort()).toEqual([1, 2]);
		const { steps } = await getProgram(t.ctx(), p.id);
		expect(steps.map((s) => s.position)).toEqual([1, 2]);
		expect(steps.map((s) => s.title).sort()).toEqual(['A', 'B']);
	});

	it('are changed only where the patch says', async () => {
		const p = await lawn();
		const a = await addStep(
			t.ctx(),
			p.id,
			{ title: 'A', trigger: date('03-01'), notes: 'Early' },
			registry
		);
		const changed = await updateStep(t.ctx(), a.id, { trigger: date('05-01') }, registry);
		expect(changed).toEqual({ ...a, trigger: date('05-01') });
		expect(await updateStep(t.ctx(), a.id, {}, registry)).toEqual(changed);
		expect(await updateStep(t.ctx(), a.id, { title: ' ' }, registry)).toMatchObject({
			title: 'Step 1'
		});
	});

	it('refuses a trigger that does not fit its kind', async () => {
		const p = await lawn();
		await expect(step(p.id, 'A', date('02-30'))).rejects.toMatchObject({
			code: 'invalid',
			fields: { 'trigger.on': expect.any(String) as string }
		});
		const a = await step(p.id, 'A');
		await expect(
			updateStep(t.ctx(), a.id, { trigger: date('02-30') }, registry)
		).rejects.toMatchObject({ code: 'invalid' });
		expect((await getProgram(t.ctx(), p.id)).steps).toEqual([a]);
	});

	it('count only from an earlier step of the same program, and an item of it', async () => {
		const p = await lawn();
		const a = await step(p.id, 'A');
		const b = await step(p.id, 'B');
		const ofB = await item(b.id, 'b');
		const other = await step((await lawn('Other')).id, 'Elsewhere');
		const refused = { code: 'invalid', message: 'Choose an earlier step.' };

		for (const stepId of [b.id, other.id, 'nope']) {
			await expect(
				updateStep(t.ctx(), a.id, { trigger: after(stepId) }, registry)
			).rejects.toMatchObject(refused);
		}
		await expect(
			updateStep(t.ctx(), b.id, { trigger: after(b.id) }, registry)
		).rejects.toMatchObject(refused);
		await expect(
			addStep(t.ctx(), p.id, { trigger: after(a.id), position: 1 }, registry)
		).rejects.toMatchObject(refused);
		await expect(step(p.id, 'C', after(a.id, ofB.id))).rejects.toMatchObject(refused);
		expect(await order(p.id)).toEqual([
			[1, 'A'],
			[2, 'B']
		]);

		const ofA = await item(a.id, 'a');
		const c = await step(p.id, 'C', after(a.id, ofA.id));
		expect(c.trigger).toEqual(after(a.id, ofA.id));
	});

	it('are not deleted, nor moved below, while another counts from them', async () => {
		const p = await lawn();
		const a = await step(p.id, 'A');
		await step(p.id, 'B', after(a.id));
		const conflict = { code: 'conflict', message: '“B” counts from this one. Change that first.' };

		await expect(deleteStep(t.ctx(), a.id)).rejects.toMatchObject(conflict);
		await expect(updateStep(t.ctx(), a.id, { position: 2 }, registry)).rejects.toMatchObject(
			conflict
		);
		expect(await order(p.id)).toEqual([
			[1, 'A'],
			[2, 'B']
		]);
	});

	it('are not moved above the one they count from', async () => {
		const p = await lawn();
		const a = await step(p.id, 'A');
		const b = await step(p.id, 'B', after(a.id));
		await expect(updateStep(t.ctx(), b.id, { position: 1 }, registry)).rejects.toMatchObject({
			code: 'invalid',
			message: 'Choose an earlier step.'
		});
		// With a trigger that no longer counts from it, the same move is fine.
		await updateStep(t.ctx(), b.id, { position: 1, trigger: date('02-01') }, registry);
		expect(await order(p.id)).toEqual([
			[1, 'B'],
			[2, 'A']
		]);
	});

	it('are left out once deleted, and can no longer be counted from or changed', async () => {
		const p = await lawn();
		const a = await step(p.id, 'A');
		const b = await step(p.id, 'B', after(a.id));
		const c = await step(p.id, 'C');
		const ofB = await item(b.id, 'b');
		await deleteStep(t.ctx(), b.id);

		expect(await order(p.id)).toEqual([
			[1, 'A'],
			[2, 'C']
		]);
		const [listed] = await listPrograms(t.ctx());
		expect(listed.steps.map((s) => s.id)).toEqual([a.id, c.id]);
		// Nothing counts from A any more.
		await updateStep(t.ctx(), a.id, { position: 2 }, registry);
		await expect(
			updateStep(t.ctx(), c.id, { trigger: after(b.id) }, registry)
		).rejects.toMatchObject({ code: 'invalid' });

		const gone = { code: 'not_found' };
		await expect(updateStep(t.ctx(), b.id, { title: 'x' }, registry)).rejects.toMatchObject(gone);
		await expect(deleteStep(t.ctx(), b.id)).rejects.toMatchObject(gone);
		await expect(item(b.id, 'x')).rejects.toMatchObject(gone);
		await expect(deleteItem(t.ctx(), ofB.id)).rejects.toMatchObject(gone);

		// The row stays, for the runs that did something of it.
		const rows = await t.db.select().from(programStep);
		expect(rows.find((row) => row.id === b.id)?.removedAt).toEqual(t.ctx().now);
	});
});

describe('items', () => {
	it('are stored as their module reads them', async () => {
		const p = await lawn();
		const a = await step(p.id, 'A');
		const made = await item(a.id, 'Feed');
		const payload = { label: 'Feed', subjects: ['front'], tags: [], adds: [] };
		expect(made).toEqual({ id: made.id, stepId: a.id, position: 1, payload });
		expect((await getProgram(t.ctx(), p.id)).steps[0].items).toEqual([made]);
	});

	it('take a new payload, read as their module reads it', async () => {
		const p = await lawn();
		const a = await step(p.id, 'A');
		const made = await item(a.id, 'Feed');
		const changed = await updateItem(
			t.ctx(),
			made.id,
			{ payload: { label: 'Lime', subjects: ['back'] } },
			registry
		);
		const payload = { label: 'Lime', subjects: ['back'], tags: [], adds: [] };
		expect(changed).toEqual({ ...made, payload });
		expect((await getProgram(t.ctx(), p.id)).steps[0].items).toEqual([changed]);
	});

	it('are checked against their module', async () => {
		const p = await lawn();
		const a = await step(p.id, 'A');
		const refused = { code: 'invalid', fields: { subjects: expect.any(String) as string } };
		await expect(
			addItem(t.ctx(), a.id, { payload: { label: 'x' } }, registry)
		).rejects.toMatchObject(refused);
		const made = await item(a.id, 'x');
		await expect(
			updateItem(t.ctx(), made.id, { payload: { label: 'y' } }, registry)
		).rejects.toMatchObject(refused);
		await expect(
			addItem(t.ctx(), a.id, { payload: { label: '\0', subjects: ['front'] } }, registry)
		).rejects.toMatchObject({ code: 'invalid' });
		expect((await getProgram(t.ctx(), p.id)).steps[0].items).toEqual([made]);
	});

	it('go where they are told, and the rest are renumbered', async () => {
		const p = await lawn();
		const a = await step(p.id, 'A');
		const one = await item(a.id, 'one');
		await item(a.id, 'two');
		await item(a.id, 'three', 1);
		expect(await labels(p.id)).toEqual([
			[1, 'three'],
			[2, 'one'],
			[3, 'two']
		]);

		const moved = await updateItem(t.ctx(), one.id, { position: 3 }, registry);
		expect(moved).toEqual({ ...one, position: 3 });
		await deleteItem(t.ctx(), (await getProgram(t.ctx(), p.id)).steps[0].items[0].id);
		expect(await labels(p.id)).toEqual([
			[1, 'two'],
			[2, 'one']
		]);
		await expect(updateItem(t.ctx(), 'nope', { position: 1 }, registry)).rejects.toMatchObject({
			code: 'not_found'
		});
	});

	it('are not deleted while a step counts from them', async () => {
		const p = await lawn();
		const a = await step(p.id, 'A');
		const counted = await item(a.id, 'counted');
		const b = await step(p.id, 'B', after(a.id, counted.id));
		await expect(deleteItem(t.ctx(), counted.id)).rejects.toMatchObject({
			code: 'conflict',
			message: '“B” counts from this one. Change that first.'
		});

		await updateStep(t.ctx(), b.id, { trigger: after(a.id) }, registry);
		await deleteItem(t.ctx(), counted.id);
		expect((await getProgram(t.ctx(), p.id)).steps[0].items).toEqual([]);
		await expect(
			updateStep(t.ctx(), b.id, { trigger: after(a.id, counted.id) }, registry)
		).rejects.toMatchObject({ code: 'invalid' });
	});
});

describe('how far a step has moved', () => {
	/** A second step that follows an item of the first, which was done two weeks early. */
	async function movedStep() {
		const p = await lawn();
		const first = await step(p.id, 'First', date('04-01'));
		const named = await item(first.id, 'named');
		const unnamed = await item(first.id, 'unnamed');
		const second = await step(p.id, 'Second', after(first.id, named.id));
		const own = await item(second.id, 'own');
		await t.db
			.update(occurrenceLine)
			.set({ state: 'done', doneOn: '2027-03-15' })
			.where(inArray(occurrenceLine.itemId, [named.id, unnamed.id]));
		await layOutProgram(t.ctx(), p.id, {}, registry);
		expect(await movedDays(p.id, second.id)).not.toBe(0);
		return { p, first, named, unnamed, second, own };
	}

	async function movedDays(programId: string, stepId: string) {
		const run = await readRun(t.ctx(), programId, 2027, registry);
		return run.occurrences.find((o) => o.stepId === stepId)!.basis.movedDays;
	}

	/** Every row a layout can write, with the transaction that last wrote it. */
	async function written() {
		const rows = [];
		for (const table of [occurrence, occurrenceLine, task]) {
			rows.push(await t.db.execute(sql`select xmin::text, * from ${table} order by id`));
		}
		return rows;
	}

	async function expectSettled(programId: string) {
		const before = await written();
		await layOutProgram(t.ctx(), programId, {}, registry);
		expect(await written()).toEqual(before);
	}

	/** For a change that no service makes yet, or that the services refuse. */
	async function changedInTheTable(programId: string, change: () => Promise<unknown>) {
		const before = await getProgram(t.ctx(), programId);
		await change();
		await afterProgramChanged(t.ctx(), programId, before, registry);
	}

	type Moved = Awaited<ReturnType<typeof movedStep>>;

	it.each<[string, (m: Moved) => Promise<unknown>]>([
		[
			'a step has new notes',
			({ second }) => updateStep(t.ctx(), second.id, { notes: 'Go slowly.' }, registry)
		],
		[
			'a step has a new title',
			({ first }) => updateStep(t.ctx(), first.id, { title: 'Start' }, registry)
		],
		[
			'a step is sent the trigger it has',
			({ first, second, named }) =>
				updateStep(t.ctx(), second.id, { trigger: after(first.id, named.id) }, registry)
		],
		[
			'an item has a new payload',
			({ own }) =>
				updateItem(t.ctx(), own.id, { payload: { label: 'more', subjects: ['front'] } }, registry)
		],
		['an item is added', ({ second }) => item(second.id, 'another')],
		[
			'an item that no trigger names is removed',
			({ unnamed }) => deleteItem(t.ctx(), unnamed.id, registry)
		],
		[
			'the program has a new name',
			({ p }) =>
				changedInTheTable(p.id, () =>
					t.db.update(program).set({ name: 'Grass' }).where(eq(program.id, p.id))
				)
		]
	])('is kept when %s', async (_, change) => {
		const moved = await movedStep();
		const { p, second } = moved;
		const before = await movedDays(p.id, second.id);

		await change(moved);

		expect(await movedDays(p.id, second.id)).toBe(before);
		await expectSettled(p.id);
	});

	it.each<[string, (m: Moved) => Promise<unknown>]>([
		[
			'a trigger changes',
			({ first, second, named }) =>
				updateStep(
					t.ctx(),
					second.id,
					{ trigger: { ...after(first.id, named.id), maxDays: 21 } as Trigger },
					registry
				)
		],
		['a step is added', ({ p }) => step(p.id, 'Third', date('06-01'))],
		[
			'an item a trigger names is removed',
			({ p, named }) =>
				changedInTheTable(p.id, () =>
					t.db
						.update(programItem)
						.set({ removedAt: t.ctx().now })
						.where(eq(programItem.id, named.id))
				)
		]
	])('starts over when %s', async (_, change) => {
		const moved = await movedStep();
		const { p, second } = moved;

		await change(moved);

		expect(await movedDays(p.id, second.id)).toBe(0);
		await expectSettled(p.id);
	});

	it.each<[string, (thirdId: string) => Promise<unknown>]>([
		['the steps change order', (id) => updateStep(t.ctx(), id, { position: 1 }, registry)],
		['a step is removed', (id) => deleteStep(t.ctx(), id, registry)]
	])('starts over when %s', async (_, change) => {
		const { p, second } = await movedStep();
		const third = await step(p.id, 'Third', date('06-01'));
		// Adding it started over, so the second step is moved again before the change.
		await t.db
			.update(occurrenceLine)
			.set({ doneOn: '2027-03-08' })
			.where(eq(occurrenceLine.state, 'done'));
		await layOutProgram(t.ctx(), p.id, {}, registry);
		expect(await movedDays(p.id, second.id)).not.toBe(0);

		await change(third.id);

		expect(await movedDays(p.id, second.id)).toBe(0);
		await expectSettled(p.id);
	});
});

import { resolve } from '$app/paths';

export const weekLists = ['due', 'coming', 'done'] as const;
export type WeekList = (typeof weekLists)[number];

export const taskPanels = ['edit', 'reschedule', 'delete'] as const;
export type TaskPanel = (typeof taskPanels)[number];

/** Everything the page shows is in its address, so it works without JavaScript and survives a reload. */
export type WeekAddress = {
	list: WeekList;
	/** The id of the area the lists are narrowed to. */
	area?: string;
	/** The add-task form is open. */
	add?: boolean;
	/** One task's row has a form open. */
	open?: { task: string; panel: TaskPanel };
	/** The id of a task that was just saved. */
	saved?: string;
};

function oneOf<T extends string>(values: readonly T[], value: string | null): T | undefined {
	return values.find((known) => known === value);
}

export function readAddress(params: URLSearchParams): WeekAddress {
	const task = params.get('task');
	const panel = oneOf(taskPanels, params.get('open'));
	return {
		list: oneOf(weekLists, params.get('list')) ?? 'due',
		area: params.get('area') ?? undefined,
		add: params.has('add'),
		open: task && panel ? { task, panel } : undefined,
		// Only what could be an id: this one is looked up.
		saved: params.get('saved')?.match(/^[\w-]+$/)?.[0]
	};
}

function query({ list, area, add, open, saved }: WeekAddress): string {
	const params = new URLSearchParams();
	if (list !== 'due') params.set('list', list);
	if (area) params.set('area', area);
	if (add) params.set('add', '1');
	if (open) {
		params.set('task', open.task);
		params.set('open', open.panel);
	}
	if (saved) params.set('saved', saved);
	return params.toString();
}

export function weekHref(address: WeekAddress): string {
	const search = query(address);
	return resolve('/(app)/week') + (search && `?${search}`);
}

/** Where a form posts to. The page it comes back to is the one at `address`. */
export function weekAction(name: string, address: WeekAddress): string {
	const search = query(address);
	return `?${search && `${search}&`}/${name}`;
}

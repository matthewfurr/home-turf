// For pages that keep everything they show in their address.

/** The forms that can be open on a task's row. */
export const taskPanels = ['edit', 'reschedule', 'delete'] as const;
export type TaskPanel = (typeof taskPanels)[number];

/** The value, if it is one of those that are known. */
export function oneOf<T extends string>(values: readonly T[], value: string | null): T | undefined {
	return values.find((known) => known === value);
}

/** The value, if it could be an id. For one that is looked up. */
export function idOf(value: string | null): string | undefined {
	return value?.match(/^[\w-]+$/)?.[0];
}

/** Where a form posts to. The page it comes back to is the one with these parameters. */
export function actionAt(name: string, params: string): string {
	return `?${params && `${params}&`}/${name}`;
}

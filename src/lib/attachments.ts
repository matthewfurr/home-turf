/**
 * For a form that was asked for, so it starts with the keyboard in its title, or in its notes if
 * the title is not there to change.
 */
export function focusTitle(form: HTMLElement) {
	const field = form.querySelector('[name="title"]') ?? form.querySelector('[name="notes"]');
	(field as HTMLElement | null)?.focus({ preventScroll: true });
}

/** For a message that could be out of sight where it appears. */
export function bringIntoView(node: HTMLElement) {
	node.scrollIntoView({ block: 'nearest' });
}

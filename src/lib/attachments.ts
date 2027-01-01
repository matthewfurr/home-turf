/** For a form that was asked for, so it starts with the keyboard in its title. */
export function focusTitle(form: HTMLElement) {
	form.querySelector<HTMLElement>('[name="title"]')?.focus({ preventScroll: true });
}

/** For a message that could be out of sight where it appears. */
export function bringIntoView(node: HTMLElement) {
	node.scrollIntoView({ block: 'nearest' });
}

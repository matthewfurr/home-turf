import { tick } from 'svelte';
import type { SubmitFunction } from '$app/forms';
import { goto } from '$app/navigation';

/**
 * For `enhance`, on a form that opens inside a page. It leaves the page scrolled where it is, keeps
 * what was typed, and when the form is refused goes to the first field that has to change.
 */
export const submitInPlace: SubmitFunction = () => {
	return async ({ result, update, formElement }) => {
		if (result.type === 'redirect') {
			// The server has already resolved it.
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			await goto(result.location, { reset: false, refreshAll: true });
			return;
		}
		// A refusal can mean that what is on screen is out of date.
		await update({ reset: false, refreshAll: true });
		await tick();
		formElement.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
	};
};

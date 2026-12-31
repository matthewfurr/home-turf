import { tick } from 'svelte';
import type { SubmitFunction } from '$app/forms';
import { goto, refreshAll } from '$app/navigation';
import { navigating } from '$app/state';

/**
 * For `enhance`, on a form that opens inside a page. It leaves the page scrolled where it is and keeps
 * what was typed. When the form is refused it goes to the first field that has to change. Someone who
 * has gone elsewhere by the time the form is saved is left there.
 */
export const submitInPlace: SubmitFunction = () => {
	const submittedFrom = location.href;
	return async ({ result, update, formElement }) => {
		if (result.type === 'redirect') {
			const leaving = navigating.complete;
			if (leaving || location.href !== submittedFrom) {
				// Where they have gone may have been loaded before the change was made.
				await leaving?.catch(() => {});
				await refreshAll();
				return;
			}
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

<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import CenteredCard from '#lib/components/shell/CenteredCard.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';

	const { heading, text } = $derived.by(() => {
		if (page.status === 404) {
			return {
				heading: 'Page not found',
				text: 'There is nothing at this address. Check it for a typing mistake.'
			};
		}
		if (page.status < 500) {
			return { heading: 'This page cannot be opened', text: page.error?.message };
		}
		return {
			heading: 'Something went wrong',
			text: 'The app could not finish that. Try again in a moment.'
		};
	});
</script>

<svelte:head><title>{heading} · Home Turf</title></svelte:head>

<!-- Always the same pattern: an error can come before the yard's day is known. -->
<CenteredCard lawnPattern="stripes">
	<h1 class="font-display text-2xl leading-tight font-extrabold text-balance">{heading}</h1>
	<p class="mt-1 text-pretty">{text}</p>
	<p class="mt-1 mb-6 text-sm text-ink-soft">Error {page.status}</p>
	<Button href={resolve('/(app)/week')} variant="primary" class="w-full">Go to This week</Button>
</CenteredCard>

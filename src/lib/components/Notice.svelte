<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import type { ClassValue } from 'svelte/elements';
	import Refusal from './Refusal.svelte';

	type Props = {
		/** What was done. */
		message?: string;
		/** Why something was not done. */
		refused?: string;
		/** For the box around either. */
		class?: ClassValue;
	};

	let { message, refused, class: className }: Props = $props();
</script>

<!-- What came of the last thing done on a page. -->
{#if refused}<Refusal message={refused} class={className} />{/if}

<!-- Always here, so that a screen reader hears what is put in it. -->
<div role="status">
	{#if message}
		<p
			class={[
				'flex items-start gap-2 rounded-lg bg-done/25 px-3 py-2 text-sm font-semibold wrap-anywhere',
				className
			]}
		>
			<CheckIcon class="mt-0.5 size-4 shrink-0" strokeWidth={3} aria-hidden="true" />
			{message}
		</p>
	{/if}
</div>

<script lang="ts">
	import LawnBackground from '#lib/components/shell/LawnBackground.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
</script>

<LawnBackground pattern={data.lawnPattern} />

<main class="grid min-h-dvh place-items-center p-4">
	<div
		class="w-full max-w-sm rounded-xl border-2 border-ink bg-panel p-6 shadow-[0_6px_0_rgb(0_0_0/0.35)]"
	>
		<p class="mb-6 flex items-center gap-2 font-display text-xl leading-none font-extrabold">
			<img src="/icons/favicon.svg" alt="" width="34" height="34" />
			Home Turf
		</p>
		{@render children()}
	</div>
</main>

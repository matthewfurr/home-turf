<script lang="ts">
	import YardForm from '#lib/components/YardForm.svelte';
	import { tools } from '#lib/shell/tools.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const tool = tools.find(({ id }) => id === 'settings')!;
</script>

<svelte:head><title>{tool.label} · Home Turf</title></svelte:head>

<div class="max-w-sm">
	<h2 class="mb-4 font-display text-lg font-extrabold">Yard</h2>
	<YardForm {form} yard={data.yard} />
	<footer class="mt-4 text-xs text-ink-soft">
		<a
			href="https://open-meteo.com/"
			target="_blank"
			rel="noopener noreferrer"
			class="inline-flex min-h-11 items-center rounded-md underline focus-visible:outline-3 focus-visible:outline-ring"
		>
			Weather data by Open-Meteo.com
		</a>
	</footer>
</div>

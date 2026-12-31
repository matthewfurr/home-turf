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
</div>

<script lang="ts">
	import YardForm from '#lib/components/YardForm.svelte';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
</script>

<svelte:head><title>Set up your yard · Home Turf</title></svelte:head>

<h1 class="font-display text-2xl leading-tight font-extrabold">Set up your yard</h1>
<p class="mt-1 mb-6 text-pretty">
	Where it is and how long it grows. You can change any of this later in Settings.
</p>

<YardForm {form} />

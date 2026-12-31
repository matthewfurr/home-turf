<script lang="ts">
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';

	let { title, art, children }: { title: string; art: string; children: Snippet } = $props();

	const headingId = $props.id();
</script>

<!-- A window on the lawn; below 768px it fills the screen and gains a way back to the launcher. -->
<section
	aria-labelledby={headingId}
	class="flex min-h-dvh flex-col bg-panel md:min-h-112 md:overflow-clip md:rounded-xl md:border-2 md:border-ink md:shadow-[0_6px_0_rgb(0_0_0/0.35)]"
>
	<header
		class="flex min-h-14 items-center gap-2 border-b-2 border-ink bg-panel-bar px-2 md:min-h-12 md:px-4"
	>
		<a
			href={resolve('/(app)/home')}
			class="-mr-1 flex min-h-11 min-w-11 items-center gap-0.5 rounded-md pr-3 pl-1 font-display font-bold focus-visible:outline-3 focus-visible:outline-ring md:hidden"
		>
			<ChevronLeftIcon class="size-5" strokeWidth={3} aria-hidden="true" />
			Home
		</a>
		<img src={art} alt="" width="32" height="32" class="size-8" />
		<h1 id={headingId} class="font-display text-xl leading-none font-extrabold">{title}</h1>
	</header>
	<div class="flex-1 p-4 md:p-6">
		{@render children()}
	</div>
</section>

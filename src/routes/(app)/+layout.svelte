<script lang="ts">
	import { invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import Launcher from '#lib/components/shell/Launcher.svelte';
	import LawnBackground from '#lib/components/shell/LawnBackground.svelte';
	import TopBar from '#lib/components/shell/TopBar.svelte';
	import { tools } from '#lib/shell/tools.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	const current = $derived(
		tools.find(({ href }) => page.url.pathname === href || page.url.pathname.startsWith(`${href}/`))
			?.id
	);

	let refreshing = false;

	/** Brings the page up to date when it is looked at again. Coming back can send both events. */
	async function refresh() {
		// Offline, loading would put an error where the page was.
		if (refreshing || document.visibilityState !== 'visible' || !navigator.onLine) return;
		refreshing = true;
		try {
			await invalidate('app:today', true);
		} finally {
			refreshing = false;
		}
	}
</script>

<svelte:document onvisibilitychange={refresh} />
<svelte:window onfocus={refresh} />

<LawnBackground pattern={data.lawnPattern} />

<!-- On a phone an open tool takes the whole screen, so the top bar stays on the home screen. -->
<div class={['sticky top-0 z-10', current && 'max-md:hidden']}>
	<TopBar date={data.today} zone={data.zone} soil={data.soil} user={data.user} />
</div>

<div class="flex items-start">
	<div class="sticky top-12 w-28 shrink-0 py-4 pl-3 max-md:hidden">
		<Launcher {tools} {current} />
	</div>
	<main class="min-w-0 flex-1 md:p-4 md:pb-8">
		{@render children()}
	</main>
</div>

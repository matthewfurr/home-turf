<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ToolWindow from '#lib/components/shell/ToolWindow.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { tools } from '#lib/shell/tools.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	const tool = tools.find(({ id }) => id === 'settings')!;
</script>

<ToolWindow title={tool.label} art={tool.art}>
	<div class="flex flex-col gap-6 md:flex-row">
		<div class="flex flex-wrap items-start justify-between gap-3 md:w-40 md:shrink-0 md:flex-col">
			{#if data.settingsPages.length > 0}
				<nav aria-label="Settings" class="md:w-full">
					<ul class="flex flex-wrap gap-1 md:flex-col">
						{#each data.settingsPages as { label, route } (route)}
							<li>
								<a
									href={resolve(route)}
									aria-current={page.route.id === route ? 'page' : undefined}
									class="flex min-h-11 items-center rounded-md border-2 border-transparent px-3 font-display font-bold hover:bg-panel-bar focus-visible:outline-3 focus-visible:outline-ring aria-[current=page]:border-ink aria-[current=page]:bg-tan"
								>
									{label}
								</a>
							</li>
						{/each}
					</ul>
				</nav>
			{/if}
			<!-- A plain form, so it works without JavaScript. -->
			<form method="POST" action={resolve('/(app)/logout')}>
				<Button type="submit" size="sm">Sign out</Button>
			</form>
		</div>
		<div class="min-w-0 flex-1">
			{@render children()}
		</div>
	</div>
</ToolWindow>

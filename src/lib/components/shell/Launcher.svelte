<script lang="ts">
	import type { ToolDef } from '#lib/shell/tools.ts';

	let { tools, current }: { tools: readonly ToolDef[]; current?: ToolDef['id'] } = $props();
</script>

<!-- A home-screen grid on a phone, a single column of desktop icons from 768px. -->
<nav aria-label="Tools">
	<ul class="grid grid-cols-3 gap-2 md:flex md:flex-col">
		{#each tools as tool (tool.id)}
			<li>
				<!-- Tools name their own address, and one may be listed before its page exists. -->
				<!-- eslint-disable svelte/no-navigation-without-resolve -->
				<a
					href={tool.href}
					aria-current={tool.id === current ? 'page' : undefined}
					class="group flex flex-col items-center gap-1 rounded-xl border-2 border-transparent px-1 pt-2.5 pb-2 font-display text-[15px] leading-tight font-bold text-white text-shadow-[0_1px_2px_rgb(0_0_0/0.6)] hover:bg-black/25 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white aria-[current=page]:border-white/70 aria-[current=page]:bg-black/35"
				>
					<img
						src={tool.art}
						alt=""
						width="64"
						height="64"
						class="size-18 drop-shadow-[0_3px_0_rgb(0_0_0/0.28)] md:size-16"
					/>
					{tool.label}
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</li>
		{/each}
	</ul>
</nav>

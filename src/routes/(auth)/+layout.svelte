<script lang="ts">
	import CenteredCard from '#lib/components/shell/CenteredCard.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
</script>

<CenteredCard lawnPattern={data.lawnPattern}>
	{@render children()}
</CenteredCard>

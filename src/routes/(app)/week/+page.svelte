<script lang="ts">
	import ToolWindow from '#lib/components/shell/ToolWindow.svelte';
</script>

<svelte:head><title>This week · Home Turf</title></svelte:head>

<ToolWindow title="This week" art="/art/tool-week.svg">
	<div class="flex flex-col items-center gap-4 py-12 text-center">
		<img src="/art/tool-week.svg" alt="" width="112" height="112" />
		<p class="max-w-sm text-pretty">
			Nothing to show yet. The jobs due in your yard this week will be listed here.
		</p>
	</div>
</ToolWindow>

<script lang="ts">
	import Launcher from '#lib/components/shell/Launcher.svelte';
	import { tools } from '#lib/shell/tools.ts';
</script>

<svelte:head><title>Home Turf</title></svelte:head>

<h1 class="sr-only">Home</h1>

<!-- The phone's home screen. A desktop already has the launcher beside the page. -->
<div class="px-4 py-6 md:hidden">
	<Launcher {tools} />
</div>

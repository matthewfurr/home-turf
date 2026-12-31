<script lang="ts">
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import type { ClassValue } from 'svelte/elements';
	import { bringIntoView } from '#lib/attachments.ts';

	let { message, class: className }: { message: string; class?: ClassValue } = $props();
</script>

<!-- Why the server turned something down, when that is about no one field. -->
<p
	role="alert"
	class={[
		'flex items-start gap-2 rounded-lg border-2 border-danger px-3 py-2 text-sm font-semibold wrap-anywhere text-danger-edge',
		className
	]}
	{@attach bringIntoView}
>
	<TriangleAlertIcon class="mt-0.5 size-4 shrink-0" strokeWidth={2.5} aria-hidden="true" />
	{message}
</p>

<script lang="ts">
	import type { Area } from '#lib/server/services/areas.ts';
	import type { YardEvent } from '#lib/server/services/events.ts';
	import { eventLooks } from '#lib/tasks/area-looks.ts';

	type Props = {
		event: YardEvent;
		areas: Area[];
		/** It goes on past this end of the shape, so the shape is left open there. */
		continuesBefore?: boolean;
		continuesAfter?: boolean;
		/** Pale all over and without caps, for a shape whose text says what is confirmed. */
		pale?: boolean;
	};

	let {
		event,
		areas,
		continuesBefore = false,
		continuesAfter = false,
		pale = false
	}: Props = $props();

	const looks = $derived(
		eventLooks(
			event,
			areas.find(({ id }) => id === event.subjectId)
		)
	);
	const both = $derived(Boolean(event.actualStart && event.actualEnd));
	// With only one end confirmed, that end has a cap of its own. Its width stands for no length of time.
	const caps = $derived({
		start: !pale && !both && !continuesBefore && Boolean(event.actualStart),
		end: !pale && !both && !continuesAfter && Boolean(event.actualEnd)
	});
	const capClass = $derived(['w-[22px] shrink-0 border-[1.5px] border-ink', looks.dot]);
</script>

<!-- What lies behind an event's name: solid once it is confirmed, dashed and paler while it is only
     expected. -->
<span class="absolute inset-0 flex rounded-[inherit] bg-plain" aria-hidden="true">
	{#if caps.start}<span class={[capClass, 'rounded-l-[inherit]']}></span>{/if}
	<span
		class={[
			'flex-1 border-y-[1.5px] border-ink',
			both ? 'border-solid' : 'border-dashed',
			both && !pale ? looks.dot : looks.faint,
			!continuesBefore && !caps.start && 'rounded-l-[inherit] border-l-[1.5px]',
			!continuesAfter && !caps.end && 'rounded-r-[inherit] border-r-[1.5px]'
		]}
	></span>
	{#if caps.end}<span class={[capClass, 'rounded-r-[inherit]']}></span>{/if}
</span>

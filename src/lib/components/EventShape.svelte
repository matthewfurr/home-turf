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
		/** Pale all over, for a shape with more in it to read than a name. */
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
	const confirmed = $derived({
		start: continuesBefore ? both : Boolean(event.actualStart),
		end: continuesAfter ? both : Boolean(event.actualEnd)
	});

	const half = (sure: boolean) => [
		'flex-1',
		sure ? 'border-solid' : 'border-dashed',
		sure && !pale ? looks.dot : looks.faint
	];
</script>

<!-- What lies behind an event's name. The half towards an end is solid once that end is confirmed,
     and dashed and paler while it is only expected. -->
<span class="absolute inset-0 flex rounded-[inherit] bg-plain" aria-hidden="true">
	<span
		class={[
			half(confirmed.start),
			'border-y-[1.5px] border-ink',
			!continuesBefore && 'rounded-l-[inherit] border-l-[1.5px]'
		]}
	></span>
	<span
		class={[
			half(confirmed.end),
			'border-y-[1.5px] border-ink',
			!continuesAfter && 'rounded-r-[inherit] border-r-[1.5px]'
		]}
	></span>
</span>

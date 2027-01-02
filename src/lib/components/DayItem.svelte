<script lang="ts">
	import type { PlainDate } from '#lib/dates.ts';
	import type { Area } from '#lib/server/services/areas.ts';
	import type { YardEvent } from '#lib/server/services/events.ts';
	import type { Task } from '#lib/server/services/tasks.ts';
	import { isOneDay } from '#lib/tasks/anchor.ts';
	import { areaLooks, eventLooks } from '#lib/tasks/area-looks.ts';
	import { isLate, progressText, statusText } from '#lib/tasks/due-text.ts';
	import { eventText } from '#lib/tasks/event-text.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { cn } from '#lib/utils.js';
	import EventShape from './EventShape.svelte';
	import TaskMark from './TaskMark.svelte';

	type Props = {
		today: PlainDate;
		areas: Area[];
		/** The address that opens it. */
		href: string;
		/** What it is an entry for: one or the other. */
		event?: YardEvent;
		task?: Task;
		/** Said first about an event, when this is not the entry for its start. */
		note?: string;
	};

	let { today, areas, href, event, task, note }: Props = $props();

	const area = $derived(areas.find(({ id }) => id === (event?.subjectId ?? task?.areaId)));
	const overdue = $derived(task !== undefined && isLate(task, today));
	const progress = $derived(task?.occurrence ? progressText(task.occurrence) : '');

	const rowClass =
		'relative flex min-h-14 items-center gap-3 px-3 py-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring';
</script>

{#snippet taskLine(task: Task)}
	<img
		src={area ? areaLooks[area.kind].art : '/art/yard-can.svg'}
		alt=""
		width="36"
		height="36"
		class="size-9"
	/>
	<span class="min-w-0">
		<span
			class={[
				'block leading-snug font-bold wrap-anywhere',
				task.status !== 'todo' && 'text-ink-soft line-through'
			]}
		>
			{task.title}
		</span>
		<span class="flex flex-wrap items-center gap-x-3 text-sm">
			<span
				class={[
					'flex items-center gap-1.5',
					overdue ? 'font-bold text-danger-edge' : 'text-ink-soft'
				]}
			>
				<TaskMark status={task.status} {overdue} />
				<span class="inline-block first-letter:uppercase">{statusText(task, today)}</span>
			</span>
			{#if progress}
				<span class="text-ink-soft">{progress}</span>
			{/if}
		</span>
	</span>
{/snippet}

<!-- One line of a day, for the phone's list and for a day that is open. -->
<!-- eslint-disable svelte/no-navigation-without-resolve -->
{#if event}
	<a
		{href}
		data-opens="event-{event.id}"
		class={[rowClass, 'hover:brightness-95', isOneDay(event) ? 'rounded-[28px]' : 'rounded-lg']}
	>
		<EventShape {event} {areas} pale />
		<img src={eventLooks(event, area).art} alt="" width="36" height="36" class="relative size-9" />
		<span class="relative min-w-0">
			<span class="block leading-snug font-bold wrap-anywhere">{event.title}</span>
			<span class="block text-sm text-pretty">
				{#if note}{note}.{/if}
				{eventText(event, today)}
			</span>
		</span>
	</a>
{:else if task?.occurrence}
	<!-- The module's page is a second place to go, so its link sits beside the one that opens the task. -->
	<div class="flex items-center rounded-lg border-2 border-line bg-plain hover:border-plain-edge">
		<!-- Its focus ring stays inside it, clear of the button beside it. -->
		<a
			{href}
			data-opens="task-{task.id}"
			class={cn(rowClass, 'min-w-0 flex-1 rounded-md focus-visible:-outline-offset-3')}
		>
			{@render taskLine(task)}
		</a>
		<Button href={task.occurrence.href} size="sm" class="mr-3 mb-1">
			Open <span class="sr-only">{task.title}</span>
		</Button>
	</div>
{:else if task}
	<a
		{href}
		data-opens="task-{task.id}"
		class={[rowClass, 'rounded-lg border-2 border-line bg-plain hover:border-plain-edge']}
	>
		{@render taskLine(task)}
	</a>
{/if}

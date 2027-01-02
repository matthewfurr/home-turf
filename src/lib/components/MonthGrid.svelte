<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import FlagIcon from '@lucide/svelte/icons/flag';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import SnowflakeIcon from '@lucide/svelte/icons/snowflake';
	import ThermometerIcon from '@lucide/svelte/icons/thermometer';
	import { fillDay, layoutSpans, type SpanSegment } from '#lib/calendar/month.ts';
	import { formatDate, formatLongDate, type PlainDate } from '#lib/dates.ts';
	import type { Area } from '#lib/server/services/areas.ts';
	import type { YardEvent } from '#lib/server/services/events.ts';
	import type { Task } from '#lib/server/services/tasks.ts';
	import { edgeDate, isFrostDate, isMilestone, isOneDay } from '#lib/tasks/anchor.ts';
	import { isLate, statusText } from '#lib/tasks/due-text.ts';
	import { eventText } from '#lib/tasks/event-text.ts';
	import EventShape from './EventShape.svelte';
	import TaskMark from './TaskMark.svelte';

	type Props = {
		/** 'YYYY-MM' */
		month: string;
		weeks: PlainDate[][];
		today: PlainDate;
		events: YardEvent[];
		tasks: Task[];
		areas: Area[];
		/** The id of the heading that names the month. */
		labelledby: string;
		/** The addresses that open a day, an event and a task. */
		dayHref: (day: PlainDate) => string;
		eventHref: (id: string) => string;
		taskHref: (id: string) => string;
		/** What is open: 'day-', 'event-' or 'task-' and which. */
		opened?: string;
	};

	let {
		month,
		weeks,
		today,
		events,
		tasks,
		areas,
		labelledby,
		dayHref,
		eventHref,
		taskHref,
		opened
	}: Props = $props();

	const id = $props.id();

	/** How many items a day has room for, one of which may have to say how many more there are. */
	const PLACES = 4;

	const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

	const eventById = $derived(new Map(events.map((event) => [event.id, event])));
	const segments = $derived(
		layoutSpans(
			events.map((e) => ({ id: e.id, start: edgeDate(e, 'start'), end: edgeDate(e, 'end') })),
			weeks
		)
	);
	const rows = $derived(
		weeks.map((week, row) => {
			const pieces = segments.filter((piece) => piece.row === row);
			return week.map((date, col) => {
				const covering = pieces.filter(({ startCol, endCol }) => startCol <= col && col <= endCol);
				const lanes = covering.map(({ lane }) => lane);
				// Each piece is drawn from the first of its days, across the rest.
				const bars = covering.filter(({ startCol, lane }) => startCol === col && lane < PLACES - 1);
				const due = tasks.filter(({ dueStart }) => dueStart === date);
				const { chips, hidden } = fillDay(lanes, due.length, PLACES);
				return {
					date,
					bars,
					/** The events of the day that have no bar in its own box. */
					others: covering
						.filter((piece) => !bars.includes(piece))
						.map((piece) => eventById.get(piece.id)!.title),
					chips: chips.map((place, i) => ({ place, task: due[i] })),
					hidden
				};
			});
		})
	);

	/** Below the line with the day's number, one line for each place. */
	const placeTop = (place: number) => `${26 + place * 24}px`;

	/** Across the days a piece covers and the lines between them, drawn in a little at a true end. */
	function barWidth({ startCol, endCol, continuesBefore, continuesAfter }: SpanSegment) {
		const days = endCol - startCol + 1;
		const inset = (continuesBefore ? 0 : 4) + (continuesAfter ? 0 : 4);
		return `calc(${days * 100}% + ${days - 1 - inset}px)`;
	}

	const itemClass =
		'absolute z-1 flex h-[22px] items-center gap-1 text-xs leading-none focus-visible:z-2 focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-ring';
</script>

<!-- The addresses come resolved from the page. -->
<!-- eslint-disable svelte/no-navigation-without-resolve -->
<table
	aria-labelledby={labelledby}
	class="isolate w-full table-fixed border-separate border-spacing-0"
>
	<thead>
		<tr>
			{#each weekdays as weekday (weekday)}
				<th
					scope="col"
					class="border-b border-line px-2 pb-1.5 text-left text-xs font-semibold text-ink-soft"
				>
					<span aria-hidden="true">{weekday.slice(0, 3)}</span>
					<span class="sr-only">{weekday}</span>
				</th>
			{/each}
		</tr>
	</thead>
	<tbody>
		{#each rows as days, row (days[0].date)}
			<tr>
				{#each days as { date, bars, others, chips, hidden }, col (date)}
					{const inMonth = $derived(date.startsWith(month))}
					{const isToday = $derived(date === today)}
					{const isOpen = $derived(opened === `day-${date}`)}
					<td
						class={[
							'group/day relative h-[124px] border-line p-0 align-top',
							col < 6 && 'border-r',
							row < rows.length - 1 && 'border-b',
							isOpen ? 'bg-tan/60' : !inMonth && 'bg-panel-bar',
							isToday && 'shadow-[inset_0_0_0_2px_var(--color-ink)]'
						]}
					>
						<!-- The link covers the whole box, under the items in it. -->
						<a
							href={dayHref(date)}
							data-sveltekit-reset={false}
							data-opens="day-{date}"
							aria-current={isOpen ? 'true' : isToday ? 'date' : undefined}
							aria-describedby={others.length ? `${id}-${date}` : undefined}
							class={[
								'flex h-[26px] items-center gap-1.5 px-1.5 text-[13px] leading-none font-bold whitespace-nowrap tabular-nums outline-none',
								'after:absolute after:inset-0 hover:after:bg-ink/4 focus-visible:after:outline-3 focus-visible:after:-outline-offset-3 focus-visible:after:outline-ring',
								!inMonth && 'font-semibold text-ink-soft'
							]}
						>
							<span class="sr-only">{formatLongDate(date, today)}</span>
							{#if isToday || isOpen}
								<span
									class={[
										'flex h-5 min-w-5 items-center justify-center rounded-full border-[1.5px] border-ink px-1',
										isOpen ? 'bg-ink text-white' : 'bg-primary'
									]}
									aria-hidden="true"
								>
									{Number(date.slice(8))}
								</span>
								<span class="text-xs">{isToday ? 'Today' : 'Open'}</span>
							{:else}
								<span class="px-1" aria-hidden="true">
									{date.endsWith('-01') ? formatDate(date, date) : Number(date.slice(8))}
								</span>
							{/if}
							<PlusIcon
								class="ml-auto size-4 text-ink-soft opacity-0 group-focus-within/day:opacity-100 group-hover/day:opacity-100"
								strokeWidth={2.5}
								aria-hidden="true"
							/>
						</a>

						{#if others.length}
							<span id="{id}-{date}" class="sr-only">Also on this day: {others.join(', ')}</span>
						{/if}

						{#each bars as bar (bar.id)}
							{const event = $derived(eventById.get(bar.id)!)}
							{const oneDay = $derived(isOneDay(event))}
							<a
								href={eventHref(event.id)}
								data-sveltekit-reset={false}
								data-opens="event-{event.id}"
								aria-current={opened === `event-${event.id}` ? 'true' : undefined}
								title={event.title}
								class={[
									itemClass,
									'px-2 font-bold hover:brightness-95',
									oneDay ? 'rounded-full' : 'rounded-[5px]',
									bar.continuesBefore ? 'left-0 rounded-l-none' : 'left-1',
									bar.continuesAfter && 'rounded-r-none',
									// Not a ring, which would make a dashed outline look solid.
									opened === `event-${event.id}` &&
										'underline decoration-2 underline-offset-2 shadow-[0_3px_6px_rgb(43_33_24/0.35)]'
								]}
								style:top={placeTop(bar.lane)}
								style:width={barWidth(bar)}
							>
								<EventShape
									{event}
									{areas}
									continuesBefore={bar.continuesBefore}
									continuesAfter={bar.continuesAfter}
								/>
								{#if oneDay}
									{const Icon = $derived(
										isFrostDate(event)
											? SnowflakeIcon
											: isMilestone(event)
												? ThermometerIcon
												: FlagIcon
									)}
									<Icon class="relative size-3 shrink-0" strokeWidth={2.75} aria-hidden="true" />
								{:else if event.actualStart && !bar.continuesBefore}
									<CheckIcon
										class={[
											'relative size-3 shrink-0', // In the middle of its cap, when it has one.
											!event.actualEnd && 'mr-1.5 -ml-[3px]'
										]}
										strokeWidth={4}
										aria-hidden="true"
									/>
								{/if}
								<span class="relative truncate py-1">{event.title}</span>
								<span class="sr-only">
									{bar.continuesBefore ? '(continued). ' : '. '}{eventText(event, today)}
								</span>
								{#if event.actualEnd && !bar.continuesAfter}
									<CheckIcon
										class={['relative ml-auto size-3 shrink-0', !event.actualStart && '-mr-[3px]']}
										strokeWidth={4}
										aria-hidden="true"
									/>
								{/if}
							</a>
						{/each}

						{#each chips as { place, task } (task.id)}
							{const overdue = $derived(isLate(task, today))}
							<a
								href={taskHref(task.id)}
								data-sveltekit-reset={false}
								data-opens="task-{task.id}"
								aria-current={opened === `task-${task.id}` ? 'true' : undefined}
								title={task.title}
								class={[
									itemClass,
									'inset-x-1 rounded-[5px] border bg-plain px-1 hover:border-ink',
									opened === `task-${task.id}`
										? 'border-ink shadow-[0_0_0_1px_var(--color-ink)]'
										: 'border-line',
									overdue ? 'font-bold text-danger-edge' : 'font-medium',
									task.status !== 'todo' && 'text-ink-soft'
								]}
								style:top={placeTop(place)}
							>
								<TaskMark status={task.status} {overdue} />
								<span class={['truncate py-1', task.status !== 'todo' && 'line-through']}>
									{task.title}
								</span>
								<span class="sr-only">, {statusText(task, today)}</span>
							</a>
						{/each}

						{#if hidden}
							<a
								href={dayHref(date)}
								data-sveltekit-reset={false}
								class={[
									itemClass,
									'inset-x-1 rounded-[5px] px-1.5 font-bold text-ink-soft hover:bg-tan hover:text-ink'
								]}
								style:top={placeTop(PLACES - 1)}
							>
								+{hidden} more <span class="sr-only">on {formatDate(date, today)}</span>
							</a>
						{/if}
					</td>
				{/each}
			</tr>
		{/each}
	</tbody>
</table>

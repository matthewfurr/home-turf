<script lang="ts">
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { formatDateRange, formatLongDate, type PlainDate } from '#lib/dates.ts';
	import type { Area } from '#lib/server/services/areas.ts';
	import type { YardEvent } from '#lib/server/services/events.ts';
	import type { Task } from '#lib/server/services/tasks.ts';
	import { edgeDate } from '#lib/tasks/anchor.ts';
	import DayItem from './DayItem.svelte';

	type Props = {
		/** 'YYYY-MM' */
		month: string;
		weeks: PlainDate[][];
		today: PlainDate;
		events: YardEvent[];
		tasks: Task[];
		areas: Area[];
		/** The addresses that open a day, an event and a task. */
		dayHref: (day: PlainDate) => string;
		eventHref: (id: string) => string;
		taskHref: (id: string) => string;
	};

	let { month, weeks, today, events, tasks, areas, dayHref, eventHref, taskHref }: Props = $props();

	/** An event is listed on the day it starts, or the first of the month if it already had, and on its last. */
	function entriesOn(date: PlainDate, first: PlainDate) {
		return events.flatMap((event) => {
			const start = edgeDate(event, 'start');
			const end = edgeDate(event, 'end');
			if (end === date && start !== date) return { event, note: 'Last day' };
			if (start === date) return { event, note: undefined };
			return date === first && start < date && end > date ? { event, note: 'Under way' } : [];
		});
	}

	/** Days with something on them, and today, each alone. The empty days between them, together. */
	const groups = $derived.by(() => {
		const days = weeks.flat().filter((date) => date.startsWith(month));
		const groups: Array<{
			dates: PlainDate[];
			entries: ReturnType<typeof entriesOn>;
			due: Task[];
		}> = [];
		let lastIsEmpty = false;
		for (const date of days) {
			const entries = entriesOn(date, days[0]);
			const due = tasks.filter(({ dueStart }) => dueStart === date);
			const isEmpty = !entries.length && !due.length && date !== today;
			if (isEmpty && lastIsEmpty) groups.at(-1)!.dates.push(date);
			else groups.push({ dates: [date], entries, due });
			lastIsEmpty = isEmpty;
		}
		return groups;
	});

	/** Whether an event listed on an earlier day goes on through these. */
	function isUnderWay(dates: PlainDate[]) {
		return events.some((e) => edgeDate(e, 'start') < dates[0] && edgeDate(e, 'end') > dates[0]);
	}

	const dayClass = 'font-display font-bold focus-visible:outline-3 focus-visible:outline-ring';
</script>

<!-- The addresses come resolved from the page. -->
<!-- eslint-disable svelte/no-navigation-without-resolve -->
<ol class="flex flex-col">
	{#each groups as { dates, entries, due } (dates[0])}
		{const date = $derived(dates[0])}
		<li id={date === today ? 'today' : undefined} class="scroll-mt-4 border-t border-line">
			{#if entries.length || due.length || date === today}
				<h3>
					<a
						href={dayHref(date)}
						data-opens="day-{date}"
						class={[dayClass, 'flex min-h-12 items-center gap-2 rounded-sm']}
					>
						{formatLongDate(date, date)}
						{#if date === today}
							<span
								class="rounded-full border-[1.5px] border-ink bg-primary px-2 py-px text-xs leading-normal"
							>
								Today
							</span>
						{/if}
						<PlusIcon class="ml-auto size-5" strokeWidth={2.5} aria-hidden="true" />
						<span class="sr-only">, open or add to this day</span>
					</a>
				</h3>
				{#if entries.length || due.length}
					<ul class="flex flex-col gap-2 pb-4">
						{#each entries as { event, note } (event.id)}
							<li><DayItem {today} {areas} {event} {note} href={eventHref(event.id)} /></li>
						{/each}
						{#each due as task (task.id)}
							<li><DayItem {today} {areas} {task} href={taskHref(task.id)} /></li>
						{/each}
					</ul>
				{:else}
					<p class="pb-4 text-sm text-ink-soft">Nothing due or starting today.</p>
				{/if}
			{:else}
				<details class="group/empty">
					<summary
						class={[
							dayClass,
							'flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-sm text-ink-soft [&::-webkit-details-marker]:hidden'
						]}
					>
						{formatDateRange(date, dates.at(-1)!, date)}
						<span class="font-sans text-sm font-normal">
							{isUnderWay(dates) ? 'Nothing new' : 'Nothing planned'}
						</span>
						<ChevronDownIcon
							class="ml-auto size-5 transition-transform group-open/empty:rotate-180 motion-reduce:transition-none"
							strokeWidth={2.5}
							aria-hidden="true"
						/>
					</summary>
					<ul class="grid grid-cols-5 gap-2 pt-1 pb-4" aria-label="Days to add to">
						{#each dates as day (day)}
							<li>
								<a
									href={dayHref(day)}
									data-opens="day-{day}"
									class={[
										dayClass,
										'flex min-h-11 items-center justify-center rounded-md border-2 border-line bg-plain tabular-nums'
									]}
								>
									<span class="sr-only">{formatLongDate(day, today)}</span>
									<span aria-hidden="true">{Number(day.slice(8))}</span>
								</a>
							</li>
						{/each}
					</ul>
				</details>
			{/if}
		</li>
	{/each}
</ol>

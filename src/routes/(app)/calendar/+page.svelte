<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import XIcon from '@lucide/svelte/icons/x';
	import { afterNavigate } from '$app/navigation';
	import { shiftMonth } from '#lib/calendar/month.ts';
	import DayItem from '#lib/components/DayItem.svelte';
	import EventDetail from '#lib/components/EventDetail.svelte';
	import EventForm from '#lib/components/EventForm.svelte';
	import MonthGrid from '#lib/components/MonthGrid.svelte';
	import MonthKey from '#lib/components/MonthKey.svelte';
	import MonthList from '#lib/components/MonthList.svelte';
	import TaskForm from '#lib/components/TaskForm.svelte';
	import TaskRow from '#lib/components/TaskRow.svelte';
	import ToolWindow from '#lib/components/shell/ToolWindow.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { formatDateRange, formatLongDate, formatMonth } from '#lib/dates.ts';
	import type { TaskPanel } from '#lib/page-address.ts';
	import { tools } from '#lib/shell/tools.ts';
	import { edgeDate } from '#lib/tasks/anchor.ts';
	import { eventText } from '#lib/tasks/event-text.ts';
	import {
		calendarAction,
		calendarHref,
		openedAt,
		readAddress,
		type CalendarAddress,
		type EventPanel
	} from './address';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const tool = tools.find(({ id }) => id === 'calendar')!;

	const address = $derived<CalendarAddress>(data.address);
	const month = $derived(data.month);
	const day = $derived(address.day);
	const opened = $derived(openedAt(address));
	/** The month with nothing open, and the same with the day that things were opened from. */
	const here = $derived<CalendarAddress>({ month });
	const onDay = $derived<CalendarAddress>({ month, day });

	const dayEvents = $derived(
		data.events.filter(
			(event) => day && edgeDate(event, 'start') <= day && edgeDate(event, 'end') >= day
		)
	);
	const dayTasks = $derived(data.tasks.filter(({ dueStart }) => dueStart === day));

	const title = $derived.by(() => {
		if (address.add) return address.add === 'task' ? 'Add a task' : 'Add an event';
		if (address.event) return address.event.panel === 'edit' ? 'Edit event' : 'Event';
		if (address.task) return 'Task';
		return day && formatLongDate(day, data.today);
	});

	const refused = $derived(
		form?.refused ?? (form?.problem?.event === data.event?.id ? undefined : form?.problem?.message)
	);
	const message = $derived.by(() => {
		if (form?.message) return form.message;
		if (refused) return '';
		if (address.outcome === 'task-deleted') return 'The task is deleted.';
		if (address.outcome === 'event-deleted') return 'The event is deleted.';
		if (address.outcome !== 'saved') return '';
		const { task, event, today } = data;
		if (event) return `“${event.title}” is saved. ${eventText(event, today)}.`;
		if (!task) return '';
		return `“${task.title}” is saved, due ${formatDateRange(task.dueStart, task.dueEnd, today)}.`;
	});

	let heading = $state<HTMLElement>();
	let panel = $state<HTMLElement>();
	let panelHeading = $state<HTMLElement>();

	function bringIntoView(node: HTMLElement) {
		node.scrollIntoView({ block: 'nearest' });
	}

	// What opens takes the keyboard. When it closes, that goes back to what opened it, if it is here.
	afterNavigate(({ from, to }) => {
		if (!from || from.route.id !== to?.route.id) return;
		const before = readAddress(from.url.searchParams);
		const was = [openedAt(before), before.event?.panel, before.task?.panel].join();
		const now = [opened, address.event?.panel, address.task?.panel].join();
		if (was === now) return;
		const active = document.activeElement;
		if (opened) {
			// A form that opens has already put the keyboard in its first field.
			if (!active?.closest('form') || !panel?.contains(active)) panelHeading?.focus();
			return;
		}
		if (active && active !== document.body) return;
		const openers = document.querySelectorAll<HTMLElement>(
			`[data-opens="${CSS.escape(openedAt(before) ?? '')}"]`
		);
		([...openers].find((opener) => opener.checkVisibility()) ?? heading)?.focus();
	});

	const headingClass =
		'rounded-sm font-display text-2xl leading-tight font-extrabold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring';
</script>

<svelte:head><title>{formatMonth(month)} · {tool.label} · Home Turf</title></svelte:head>

<!-- Addresses come resolved from `calendarHref`, which the linter cannot see. -->
<!-- eslint-disable svelte/no-navigation-without-resolve -->
<ToolWindow title={tool.label} art={tool.art}>
	<div class="md:-m-6">
		<div class="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 md:mb-0 md:px-4 md:py-3">
			<h2
				bind:this={heading}
				id="month-heading"
				tabindex="-1"
				aria-live="polite"
				class={[headingClass, 'max-md:text-xl']}
			>
				{formatMonth(month)}
			</h2>

			<!-- Always here, so that a screen reader hears what is put in it. -->
			<div class="min-w-0 max-md:order-last max-md:w-full max-md:empty:hidden md:flex-1">
				{#if refused}
					<p
						role="alert"
						class="flex items-start gap-2 rounded-lg border-2 border-danger px-3 py-1.5 text-sm font-semibold wrap-anywhere text-danger-edge"
						{@attach bringIntoView}
					>
						<TriangleAlertIcon
							class="mt-0.5 size-4 shrink-0"
							strokeWidth={2.5}
							aria-hidden="true"
						/>
						{refused}
					</p>
				{/if}
				<div role="status">
					{#if message}
						<p
							class="flex items-start gap-2 rounded-lg bg-done/25 px-3 py-2 text-sm font-semibold wrap-anywhere md:w-fit"
						>
							<CheckIcon class="mt-0.5 size-4 shrink-0" strokeWidth={3} aria-hidden="true" />
							{message}
						</p>
					{/if}
				</div>
			</div>

			<nav aria-label="Month" class="ml-auto flex items-center gap-2 pb-1">
				<!-- On a phone this also goes down the list to today. -->
				<Button href="{calendarHref({})}#today" size="sm">Today</Button>
				<Button
					href={calendarHref({ month: shiftMonth(month, -1) })}
					size="sm"
					class="px-2"
					data-sveltekit-reset={false}
				>
					<ChevronLeftIcon strokeWidth={3} aria-hidden="true" />
					<span class="sr-only">Previous month, {formatMonth(shiftMonth(month, -1))}</span>
				</Button>
				<Button
					href={calendarHref({ month: shiftMonth(month, 1) })}
					size="sm"
					class="px-2"
					data-sveltekit-reset={false}
				>
					<ChevronRightIcon strokeWidth={3} aria-hidden="true" />
					<span class="sr-only">Next month, {formatMonth(shiftMonth(month, 1))}</span>
				</Button>
			</nav>
		</div>

		<div class="flex items-stretch">
			<!-- Beside what is open there is room for the month only on a wide screen. -->
			<div class={['min-w-0 flex-1', opened && 'max-lg:hidden']}>
				<div class="max-md:hidden">
					<MonthGrid
						{month}
						weeks={data.weeks}
						today={data.today}
						events={data.events}
						tasks={data.tasks}
						areas={data.areas}
						labelledby="month-heading"
						dayHref={(day: string) => calendarHref({ month, day })}
						eventHref={(id: string) => calendarHref({ month, event: { id } })}
						taskHref={(id: string) => calendarHref({ month, task: { id } })}
						{opened}
					/>
					<MonthKey />
				</div>
				<div class="md:hidden">
					<MonthList
						{month}
						weeks={data.weeks}
						today={data.today}
						events={data.events}
						tasks={data.tasks}
						areas={data.areas}
						dayHref={(day: string) => calendarHref({ month, day })}
						eventHref={(id: string) => calendarHref({ month, event: { id } })}
						taskHref={(id: string) => calendarHref({ month, task: { id } })}
					/>
				</div>
			</div>

			{#if opened}
				<section
					bind:this={panel}
					aria-labelledby="panel-heading"
					class="min-w-0 flex-1 border-line max-md:border-t max-md:pt-4 md:border-t md:p-5 lg:w-80 lg:flex-none lg:border-l xl:w-88"
				>
					<div class="lg:sticky lg:top-16">
						<div class="mb-4 flex items-start justify-between gap-3">
							<h2
								bind:this={panelHeading}
								id="panel-heading"
								tabindex="-1"
								class={[headingClass, 'text-xl']}
							>
								{title}
							</h2>
							<Button
								href={calendarHref(opened === `day-${day}` ? here : onDay)}
								size="sm"
								class="-mt-0.5 px-2"
								data-sveltekit-reset={false}
							>
								<XIcon strokeWidth={3} aria-hidden="true" />
								<span class="sr-only">Close</span>
							</Button>
						</div>

						{#if address.add === 'task'}
							<TaskForm
								today={data.today}
								areas={data.areas}
								events={data.eventChoices}
								action={calendarAction('create', { ...onDay, add: 'task' })}
								preview={calendarAction('preview', { ...onDay, add: 'task' })}
								cancel={calendarHref(onDay)}
								values={{ dueStart: day!, dueEnd: day!, ...form?.values }}
								errors={form?.fields}
							/>
						{:else if address.add === 'event'}
							<EventForm
								day={day!}
								areas={data.areas}
								action={calendarAction('createEvent', { ...onDay, add: 'event' })}
								cancel={calendarHref(onDay)}
								values={form?.values}
								errors={form?.fields}
							/>
						{:else if data.event}
							{const id = $derived(data.event.id)}
							<EventDetail
								event={data.event}
								today={data.today}
								areas={data.areas}
								action={(name: string, panel?: EventPanel) =>
									calendarAction(name, { ...onDay, event: { id, panel } })}
								href={(panel?: EventPanel) => calendarHref({ ...onDay, event: { id, panel } })}
								open={address.event?.panel}
								followers={data.followers}
								problem={form?.problem?.event === id ? form.problem : undefined}
								refused={form?.event === id ? form : undefined}
							/>
						{:else if data.task}
							{const id = $derived(data.task.id)}
							<ul>
								<TaskRow
									task={data.task}
									today={data.today}
									areas={data.areas}
									action={(name: string, panel?: TaskPanel) =>
										calendarAction(name, { ...onDay, task: { id, panel } })}
									href={(panel?: TaskPanel) => calendarHref({ ...onDay, task: { id, panel } })}
									open={address.task?.panel}
									refused={form?.task === id ? form : undefined}
									onmarked={() => panelHeading?.focus({ preventScroll: true })}
								/>
							</ul>
						{:else}
							{#if dayEvents.length || dayTasks.length}
								<ul class="mb-5 flex flex-col gap-2">
									{#each dayEvents as event (event.id)}
										<li>
											<DayItem
												today={data.today}
												areas={data.areas}
												{event}
												href={calendarHref({ ...onDay, event: { id: event.id } })}
											/>
										</li>
									{/each}
									{#each dayTasks as task (task.id)}
										<li>
											<DayItem
												today={data.today}
												areas={data.areas}
												{task}
												href={calendarHref({ ...onDay, task: { id: task.id } })}
											/>
										</li>
									{/each}
								</ul>
							{:else}
								<p class="mb-5 text-ink-soft">Nothing on this day yet.</p>
							{/if}
							<div class="flex flex-wrap gap-3">
								<Button
									variant="primary"
									href={calendarHref({ ...onDay, add: 'task' })}
									data-sveltekit-reset={false}
								>
									<PlusIcon strokeWidth={3} aria-hidden="true" />
									Add a task
								</Button>
								<Button
									href={calendarHref({ ...onDay, add: 'event' })}
									data-sveltekit-reset={false}
								>
									<PlusIcon strokeWidth={3} aria-hidden="true" />
									Add an event
								</Button>
							</div>
						{/if}
					</div>
				</section>
			{/if}
		</div>
	</div>
</ToolWindow>

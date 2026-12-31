<script lang="ts">
	import CalendarClockIcon from '@lucide/svelte/icons/calendar-clock';
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Field from '#lib/components/ui/field/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { addDays, formatDateRange, type PlainDate } from '#lib/dates.ts';
	import { anchorForm } from '#lib/schemas/tasks.ts';
	import type { Area } from '#lib/server/services/areas.ts';
	import type { YardEvent } from '#lib/server/services/events.ts';
	import type { Task } from '#lib/server/services/tasks.ts';
	import { submitInPlace } from '#lib/submit-in-place.ts';
	import { dueWindow, edgeDate } from '#lib/tasks/anchor.ts';

	type Props = {
		today: PlainDate;
		areas: Area[];
		/** Where the form posts to. */
		action: string;
		/** Where Cancel goes. */
		cancel: string;
		/** The task to change. Its dates are changed by rescheduling, so only a new task has them here. */
		task?: Task;
		/** The events a new task can follow. */
		events?: YardEvent[];
		/** Posts back to show the dates a new task would get, for a browser without JavaScript. */
		preview?: string;
		/** What the fields start out holding, by field name. */
		values?: Record<string, string>;
		/** A message for each field the server refused. */
		errors?: Record<string, string>;
	};

	let {
		today,
		areas,
		action,
		cancel,
		task,
		events = [],
		preview,
		values = {},
		errors = {}
	}: Props = $props();

	const id = $props.id();

	// The fields keep what is typed in them, whatever is loaded again around them.
	const start = untrack(() => ({
		title: task?.title ?? '',
		notes: task?.notes ?? '',
		areaId: task?.areaId ?? '',
		dueStart: today,
		dueEnd: addDays(today, 6),
		eventId: '',
		edge: 'end',
		offsetDays: '0',
		windowDays: '7',
		when: 'dates',
		...values
	}));
	let eventId = $state(start.eventId);
	let edge = $state(start.edge);
	let offsetDays = $state<string | number>(start.offsetDays);
	let windowDays = $state<string | number>(start.windowDays);

	// An archived area takes no new tasks, but a task that has one can keep it.
	const areaChoices = $derived(areas.filter((a) => !a.archivedAt || a.id === task?.areaId));

	const event = $derived(events.find((e) => e.id === eventId));
	const due = $derived.by(() => {
		const anchor = anchorForm.safeParse({
			eventId,
			edge,
			offsetDays: String(offsetDays),
			windowDays: String(windowDays)
		});
		return event && anchor.success ? dueWindow(event, anchor.data) : undefined;
	});

	const selectClass =
		'h-11 w-full min-w-0 rounded-md border-2 border-input bg-white px-2.5 text-base focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none aria-invalid:border-destructive md:h-9 md:text-sm';
	const choiceClass =
		'flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-md border-2 border-transparent px-3 font-display font-bold has-checked:border-ink has-checked:bg-plain has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring md:min-h-9';

	function eventDates(e: YardEvent) {
		return formatDateRange(edgeDate(e, 'start'), edgeDate(e, 'end'), today);
	}

	/** What ties a field to its message, when it has one. */
	function invalid(name: string, hint?: string) {
		const described = [hint, errors[name] && `${id}-${name}-error`].filter(Boolean).join(' ');
		return {
			'aria-invalid': errors[name] ? true : undefined,
			'aria-describedby': described || undefined
		} as const;
	}

	/** The form was asked for, so it starts with the keyboard in it. */
	function focusFirst(form: HTMLFormElement) {
		form.querySelector<HTMLElement>('[name="title"]')?.focus({ preventScroll: true });
	}
</script>

{#snippet problem(name: string)}
	{#if errors[name]}<Field.Error id="{id}-{name}-error">{errors[name]}</Field.Error>{/if}
{/snippet}

<form method="POST" {action} novalidate {@attach enhance(submitInPlace)} {@attach focusFirst}>
	{#if task}<input type="hidden" name="id" value={task.id} />{/if}
	{#if preview}
		<noscript>
			<!-- Enter uses a form's first button. This keeps that from being the preview. -->
			<button type="submit" hidden>Add task</button>
		</noscript>
	{/if}
	{#if errors.form}
		<p role="alert" class="mb-4 font-bold text-destructive">{errors.form}</p>
	{/if}

	<div class={['grid gap-x-10 gap-y-6', !task && 'xl:grid-cols-2']}>
		<div class="flex min-w-0 flex-col gap-4">
			<Field.Field data-invalid={errors.title ? true : undefined}>
				<Field.Label for="{id}-title">Title</Field.Label>
				<Input
					id="{id}-title"
					name="title"
					value={start.title}
					required
					maxlength={120}
					autocomplete="off"
					{...invalid('title')}
				/>
				{@render problem('title')}
			</Field.Field>

			<Field.Field data-invalid={errors.areaId ? true : undefined}>
				<Field.Label for="{id}-area">Area</Field.Label>
				<!-- The browser's own select: it works without JavaScript. -->
				<select
					id="{id}-area"
					name="areaId"
					value={start.areaId}
					class={selectClass}
					{...invalid('areaId')}
				>
					<option value="">No area</option>
					{#each areaChoices as area (area.id)}
						<option value={area.id}>{area.name}</option>
					{/each}
				</select>
				{@render problem('areaId')}
			</Field.Field>

			<Field.Field data-invalid={errors.notes ? true : undefined}>
				<Field.Label for="{id}-notes">Notes (optional)</Field.Label>
				<Textarea
					id="{id}-notes"
					name="notes"
					value={start.notes}
					class="min-h-24"
					{...invalid('notes')}
				/>
				{@render problem('notes')}
			</Field.Field>
		</div>

		{#if !task}
			<!-- Which half shows is decided by the checked choice alone, so it works without JavaScript. -->
			<fieldset class="group/when min-w-0" aria-describedby={errors.when && `${id}-when-error`}>
				<legend class="mb-3 text-sm leading-snug font-medium">When is it due?</legend>
				<div class="flex gap-1 rounded-lg bg-tan p-1">
					<label class={choiceClass}>
						<input
							type="radio"
							name="when"
							value="dates"
							checked={start.when !== 'event'}
							class="size-4 outline-none"
						/>
						On dates
					</label>
					<label class={choiceClass}>
						<input
							type="radio"
							name="when"
							value="event"
							checked={start.when === 'event'}
							class="size-4 outline-none"
						/>
						After an event
					</label>
				</div>
				{@render problem('when')}

				<div class="mt-4 hidden grid-cols-2 gap-4 group-has-[[value=dates]:checked]/when:grid">
					<Field.Field data-invalid={errors.dueStart ? true : undefined}>
						<Field.Label for="{id}-start">Start</Field.Label>
						<Input
							id="{id}-start"
							type="date"
							name="dueStart"
							value={start.dueStart}
							{...invalid('dueStart')}
						/>
						{@render problem('dueStart')}
					</Field.Field>
					<Field.Field data-invalid={errors.dueEnd ? true : undefined}>
						<Field.Label for="{id}-end">End</Field.Label>
						<Input
							id="{id}-end"
							type="date"
							name="dueEnd"
							value={start.dueEnd}
							{...invalid('dueEnd')}
						/>
						{@render problem('dueEnd')}
					</Field.Field>
				</div>

				<div class="mt-4 hidden flex-col gap-4 group-has-[[value=event]:checked]/when:flex">
					<Field.Field data-invalid={errors.eventId ? true : undefined}>
						<Field.Label for="{id}-event">Event</Field.Label>
						<select
							id="{id}-event"
							name="eventId"
							bind:value={eventId}
							class={selectClass}
							{...invalid('eventId')}
						>
							<option value="">Choose an event</option>
							{#each events as choice (choice.id)}
								<option value={choice.id}>{choice.title} ({eventDates(choice)})</option>
							{/each}
						</select>
						{@render problem('eventId')}
					</Field.Field>

					<Field.Field data-invalid={errors.edge ? true : undefined}>
						<Field.Label for="{id}-edge">Count from</Field.Label>
						<select
							id="{id}-edge"
							name="edge"
							bind:value={edge}
							class={selectClass}
							{...invalid('edge')}
						>
							<option value="start">when it starts</option>
							<option value="end">when it ends</option>
						</select>
						{@render problem('edge')}
					</Field.Field>

					<div class="grid grid-cols-2 items-start gap-4">
						<Field.Field data-invalid={errors.offsetDays ? true : undefined}>
							<Field.Label for="{id}-offset">Days after</Field.Label>
							<Input
								id="{id}-offset"
								type="number"
								name="offsetDays"
								step="1"
								bind:value={offsetDays}
								{...invalid('offsetDays', `${id}-offset-hint`)}
							/>
							<Field.Description id="{id}-offset-hint">
								0 is the same day. For days before, use a minus: -7.
							</Field.Description>
							{@render problem('offsetDays')}
						</Field.Field>
						<Field.Field data-invalid={errors.windowDays ? true : undefined}>
							<Field.Label for="{id}-window">Days to do it in</Field.Label>
							<Input
								id="{id}-window"
								type="number"
								name="windowDays"
								min="1"
								step="1"
								bind:value={windowDays}
								{...invalid('windowDays')}
							/>
							{@render problem('windowDays')}
						</Field.Field>
					</div>

					<div class="flex gap-2.5 rounded-lg bg-panel-bar px-3 py-2.5 text-sm">
						<CalendarClockIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
						<p aria-live="polite">
							{#if due}
								<strong>Due {formatDateRange(due.dueStart, due.dueEnd, today)}.</strong>
								It moves if the event does.
							{:else}
								The due dates show here once you have chosen an event.
							{/if}
						</p>
					</div>
					{#if preview}
						<noscript>
							<Button type="submit" size="sm" formaction={preview}>Show the due dates</Button>
						</noscript>
					{/if}
				</div>
			</fieldset>
		{/if}
	</div>

	<div class="mt-6 flex flex-wrap gap-3">
		{#if task}
			<Button type="submit" size="sm">Save <span class="sr-only">{task.title}</span></Button>
		{:else}
			<Button type="submit" variant="primary">Add task</Button>
		{/if}
		<Button href={cancel} size={task ? 'sm' : 'default'} data-sveltekit-reset={false}>
			Cancel
		</Button>
	</div>
</form>

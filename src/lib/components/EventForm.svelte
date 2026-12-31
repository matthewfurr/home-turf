<script lang="ts">
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Field from '#lib/components/ui/field/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import type { PlainDate } from '#lib/dates.ts';
	import type { Area } from '#lib/server/services/areas.ts';
	import type { YardEvent } from '#lib/server/services/events.ts';
	import { submitInPlace } from '#lib/submit-in-place.ts';
	import { isOneDay } from '#lib/tasks/anchor.ts';
	import { choiceClass, selectClass } from './form-classes';

	type Props = {
		/** The day a new event starts and ends on, until something else is chosen. */
		day: PlainDate;
		areas: Area[];
		/** Where the form posts to. */
		action: string;
		/** Where Cancel goes. */
		cancel: string;
		/** The event to change. */
		event?: YardEvent;
		/** What the fields start out holding, by field name. */
		values?: Record<string, string>;
		/** What the server refused, by field name. It can name a date this form does not have. */
		errors?: Record<string, string>;
	};

	let { day, areas, action, cancel, event, values = {}, errors = {} }: Props = $props();

	const id = $props.id();

	// The fields keep what is typed in them, whatever is loaded again or refused around them.
	const fields = $state(
		untrack(() => ({
			title: event?.title ?? '',
			subjectId: event?.subjectId ?? '',
			length: !event || isOneDay(event) ? 'day' : 'span',
			expectedStart: event?.expectedStart ?? day,
			expectedEnd: event?.expectedEnd ?? day,
			...values
		}))
	);

	// An archived area takes no new events, but an event that has one can keep it.
	const areaChoices = $derived(areas.filter((a) => !a.archivedAt || a.id === event?.subjectId));

	const shown = $derived(
		['title', 'subjectId', 'length', 'expectedStart'].concat(
			fields.length === 'day' ? [] : 'expectedEnd'
		)
	);
	/** What is about something else than the fields that show, such as a date confirmed earlier. */
	const general = $derived(Object.keys(errors).find((name) => !shown.includes(name)));

	/** What ties a field to its message, when it has one. */
	function invalid(name: string) {
		return {
			'aria-invalid': errors[name] ? true : undefined,
			'aria-describedby': errors[name] ? `${id}-${name}-error` : undefined
		} as const;
	}

	/** The form was asked for, so it starts with the keyboard in it. */
	function focusFirst(form: HTMLFormElement) {
		form.querySelector<HTMLElement>('[name="title"]')?.focus({ preventScroll: true });
	}

	function bringIntoView(node: HTMLElement) {
		node.scrollIntoView({ block: 'nearest' });
	}
</script>

{#snippet problem(name: string)}
	{#if errors[name]}<Field.Error id="{id}-{name}-error">{errors[name]}</Field.Error>{/if}
{/snippet}

<form method="POST" {action} novalidate {@attach enhance(submitInPlace)} {@attach focusFirst}>
	{#if event}<input type="hidden" name="id" value={event.id} />{/if}
	{#if general}
		<p
			role="alert"
			class="mb-4 flex items-start gap-2 rounded-lg border-2 border-danger px-3 py-2 text-sm font-semibold text-danger-edge"
			{@attach bringIntoView}
		>
			<TriangleAlertIcon class="mt-0.5 size-4 shrink-0" strokeWidth={2.5} aria-hidden="true" />
			{errors[general]}
		</p>
	{/if}

	<div class="flex flex-col gap-4">
		<Field.Field data-invalid={errors.title ? true : undefined}>
			<Field.Label for="{id}-title">Title</Field.Label>
			<Input
				id="{id}-title"
				name="title"
				bind:value={fields.title}
				required
				maxlength={120}
				autocomplete="off"
				{...invalid('title')}
			/>
			{@render problem('title')}
		</Field.Field>

		<Field.Field data-invalid={errors.subjectId ? true : undefined}>
			<Field.Label for="{id}-subject">About</Field.Label>
			<select
				id="{id}-subject"
				name="subjectId"
				bind:value={fields.subjectId}
				class={selectClass}
				{...invalid('subjectId')}
			>
				<option value="">Whole yard</option>
				{#each areaChoices as area (area.id)}
					<option value={area.id}>{area.name}</option>
				{/each}
			</select>
			{@render problem('subjectId')}
		</Field.Field>

		<!-- Whether there is an end date is decided by the checked choice alone, so it works without
		     JavaScript. -->
		<fieldset class="group/length min-w-0" {...invalid('length')}>
			<legend class="mb-3 text-sm leading-snug font-medium">
				How long is it expected to last?
			</legend>
			<div class="flex gap-1 rounded-lg bg-tan p-1">
				{#each [{ value: 'day', label: 'One day' }, { value: 'span', label: 'Longer' }] as choice (choice.value)}
					<label class={choiceClass}>
						<input
							type="radio"
							name="length"
							value={choice.value}
							bind:group={fields.length}
							class="size-4 outline-none"
						/>
						{choice.label}
					</label>
				{/each}
			</div>
			{@render problem('length')}

			<div class="mt-4 grid grid-cols-2 items-start gap-4">
				<Field.Field data-invalid={errors.expectedStart ? true : undefined}>
					<Field.Label for="{id}-start">
						<span class="hidden group-has-[[value=day]:checked]/length:inline">Date</span>
						<span class="group-has-[[value=day]:checked]/length:hidden">Start</span>
					</Field.Label>
					<Input
						id="{id}-start"
						type="date"
						name="expectedStart"
						bind:value={fields.expectedStart}
						{...invalid('expectedStart')}
					/>
					{@render problem('expectedStart')}
				</Field.Field>
				<Field.Field
					class="group-has-[[value=day]:checked]/length:hidden"
					data-invalid={errors.expectedEnd ? true : undefined}
				>
					<Field.Label for="{id}-end">End</Field.Label>
					<Input
						id="{id}-end"
						type="date"
						name="expectedEnd"
						bind:value={fields.expectedEnd}
						{...invalid('expectedEnd')}
					/>
					{@render problem('expectedEnd')}
				</Field.Field>
			</div>
		</fieldset>
	</div>

	<div class="mt-6 flex flex-wrap gap-3">
		<Button type="submit" variant="primary">{event ? 'Save event' : 'Add event'}</Button>
		<Button href={cancel} data-sveltekit-reset={false}>Cancel</Button>
	</div>
</form>

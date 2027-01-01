<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { tick } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Field from '#lib/components/ui/field/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { formatDate, formatDateRange, type PlainDate } from '#lib/dates.ts';
	import type { Area } from '#lib/server/services/areas.ts';
	import type { YardEvent } from '#lib/server/services/events.ts';
	import { isOneDay } from '#lib/tasks/anchor.ts';
	import { eventLooks } from '#lib/tasks/area-looks.ts';

	type Props = {
		event: YardEvent;
		today: PlainDate;
		areas: Area[];
		/** Where a form of this name posts to. */
		action: (name: 'confirm' | 'unconfirm') => string;
		/** Why the server refused the last change to this event, and what was sent if a date was typed. */
		problem?: { message: string; field: string; date?: string; edge?: string };
		/** Says everything in words, for a card that is not one of a list. */
		full?: boolean;
		/** The card is gone after a change to its event, along with the keyboard's place in it. */
		onleft?: () => void;
	};

	let { event, today, areas, action, problem, full = false, onleft }: Props = $props();

	const id = $props.id();
	const area = $derived(areas.find((a) => a.id === event.subjectId));

	const { art } = $derived(eventLooks(event, area));

	// A one-day event happens whole. A span starts, and later finishes.
	const edges = $derived(
		isOneDay(event)
			? [{ edge: 'both', label: 'Happened', date: event.actualStart }]
			: [
					{ edge: 'start', label: 'Started', date: event.actualStart },
					{ edge: 'end', label: 'Finished', date: event.actualEnd }
				]
	);
	const confirmed = $derived(edges.filter(({ date }) => date));
	const edgeRefused = $derived(problem?.field === 'edge');
	const dateRefused = $derived(problem?.date !== undefined && !edgeRefused);
	const unconfirmed = $derived(edges.filter(({ date }) => !date));

	let anotherDate = $state<HTMLDetailsElement>();
	let card = $state<HTMLElement>();

	const confirm: SubmitFunction = () => {
		return async ({ result, update }) => {
			await update({ reset: false, navigate: false, refreshAll: true });
			await tick();
			if (!card) onleft?.();
			if (result.type !== 'success') return;
			anotherDate?.removeAttribute('open');
			// The button that was pressed is gone.
			card?.focus({ preventScroll: true });
		};
	};
</script>

<article
	bind:this={card}
	tabindex="-1"
	aria-labelledby="{id}-title"
	class="rounded-lg border-2 border-line bg-plain p-3 focus-visible:outline-3 focus-visible:outline-ring"
>
	<div class="flex gap-3">
		<img src={art} alt="" width="48" height="48" class="size-12 shrink-0" />
		<div class="min-w-0">
			<h3 id="{id}-title" class="leading-snug font-bold text-pretty wrap-anywhere">
				{event.title}
			</h3>
			<p class="mt-0.5 text-sm text-pretty wrap-anywhere text-ink-soft">
				{#if area || full}<span class="block">{area?.name ?? 'Whole yard'}</span>{/if}
				Expected {formatDateRange(event.expectedStart, event.expectedEnd, today)}
			</p>
		</div>
	</div>

	{#if confirmed.length}
		<ul class="mt-3 flex flex-col gap-2">
			{#each confirmed as { edge, label, date } (edge)}
				<li class="flex items-center gap-2 text-sm font-semibold">
					<CheckIcon class="size-4 text-done-edge" strokeWidth={3} aria-hidden="true" />
					{label}
					{date === today ? 'today' : formatDate(date!, today)}
					<form
						method="POST"
						action={action('unconfirm')}
						class="ml-auto"
						{@attach enhance(confirm)}
					>
						<input type="hidden" name="id" value={event.id} />
						<input type="hidden" name="edge" value={edge} />
						<Button type="submit" size="sm">
							Undo <span class="sr-only">{label.toLowerCase()} for {event.title}</span>
						</Button>
					</form>
				</li>
			{/each}
		</ul>
	{/if}

	{#if full && unconfirmed.length}
		<p class="mt-2 text-sm text-ink-soft">
			{#if !confirmed.length}
				Nothing confirmed yet.
			{:else}
				{unconfirmed[0].edge === 'start' ? 'Start' : 'Finish'} not confirmed yet.
			{/if}
		</p>
	{/if}

	{#if problem}
		<p id="{id}-problem" role="alert" class="mt-3 text-sm text-destructive">{problem.message}</p>
	{/if}

	{#if unconfirmed.length}
		<form method="POST" action={action('confirm')} class="mt-3" {@attach enhance(confirm)}>
			<input type="hidden" name="id" value={event.id} />
			<div class="flex flex-wrap gap-3">
				{#each unconfirmed as { edge, label } (edge)}
					<Button type="submit" name="edge" value={edge} size="sm">
						{label} <span class="sr-only">today: {event.title}</span>
					</Button>
				{/each}
			</div>
		</form>
		<details bind:this={anotherDate} class="group/date mt-3" open={problem?.date !== undefined}>
			<summary
				class="-my-1 inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-sm text-sm underline underline-offset-4 hover:decoration-2 focus-visible:outline-3 focus-visible:outline-ring md:min-h-7 [&::-webkit-details-marker]:hidden"
			>
				On another date <span class="sr-only">for {event.title}</span>
				<ChevronDownIcon
					class="size-4 transition-transform group-open/date:rotate-180 motion-reduce:transition-none"
					aria-hidden="true"
				/>
			</summary>
			<form
				method="POST"
				action={action('confirm')}
				novalidate
				class="mt-2 flex flex-col gap-3"
				{@attach enhance(confirm)}
			>
				<input type="hidden" name="id" value={event.id} />
				{#if unconfirmed.length > 1}
					<!-- Neither is chosen beforehand, so that Enter in the date cannot confirm the wrong end. -->
					<fieldset aria-describedby={edgeRefused ? `${id}-problem` : undefined}>
						<legend class="mb-1 text-sm leading-snug font-medium">What happened</legend>
						<div class="flex flex-wrap gap-x-5">
							{#each unconfirmed as { edge, label } (edge)}
								<label class="flex min-h-11 cursor-pointer items-center gap-2 text-sm md:min-h-8">
									<input
										type="radio"
										name="edge"
										value={edge}
										checked={problem?.edge === edge}
										class="size-4 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring"
									/>
									{label}
								</label>
							{/each}
						</div>
					</fieldset>
				{:else}
					<input type="hidden" name="edge" value={unconfirmed[0].edge} />
				{/if}
				<Field.Field data-invalid={dateRefused ? true : undefined}>
					<Field.Label for="{id}-date">Date</Field.Label>
					<Input
						id="{id}-date"
						type="date"
						name="date"
						value={problem?.date ?? today}
						aria-invalid={dateRefused ? true : undefined}
						aria-describedby={dateRefused ? `${id}-problem` : undefined}
					/>
				</Field.Field>
				<Button type="submit" size="sm" class="self-start">
					{unconfirmed.length > 1 ? 'Save date' : `${unconfirmed[0].label} then`}
					<span class="sr-only">: {event.title}</span>
				</Button>
			</form>
		</details>
	{/if}
</article>

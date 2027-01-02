<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';
	import type { PlainDate } from '#lib/dates.ts';
	import type { Area } from '#lib/server/services/areas.ts';
	import type { YardEvent } from '#lib/server/services/events.ts';
	import { submitInPlace } from '#lib/submit-in-place.ts';
	import { isFixed, isMilestone } from '#lib/tasks/anchor.ts';
	import { expectedText } from '#lib/tasks/expected-text.ts';
	import EventCard from './EventCard.svelte';
	import EventForm from './EventForm.svelte';

	type Panel = 'edit' | 'delete';
	type Props = {
		event: YardEvent;
		today: PlainDate;
		areas: Area[];
		/** Where a form of this name posts to. */
		action: (name: 'confirm' | 'unconfirm' | 'updateEvent' | 'deleteEvent', open?: Panel) => string;
		/** The address of the page with one of this event's forms open, or with none. */
		href: (open?: Panel) => string;
		/** The form that is open. */
		open?: Panel;
		/** How many tasks follow the event. Only asked for when it is about to be deleted. */
		followers: number;
		/** Why the server refused to confirm it, or to take that back. */
		problem?: { message: string; field: string; date?: string; edge?: string };
		/** What the server refused in the edit form. */
		refused?: { values?: Record<string, string>; fields?: Record<string, string> };
	};

	let { event, today, areas, action, href, open, followers, problem, refused }: Props = $props();

	const expected = $derived(event.expectedBy && expectedText(event.expectedBy));

	/** Starts the keyboard on the way out, not on the red button. */
	function takeFocus(form: HTMLFormElement) {
		form.querySelector('a')?.focus({ preventScroll: true });
	}
</script>

{#if isFixed(event)}
	<EventCard {event} {today} {areas} {action} {problem} full />
	{#if isMilestone(event)}
		<!-- One confirmed by hand is the household's own word, so nothing is said of the readings. -->
		{#if !event.actualStart && expected}
			<p class="mt-4 text-sm text-pretty text-ink-soft">
				{expected.before}
				{#if expected.after}
					<!-- Open-Meteo's license asks for this link wherever its data is used. -->
					<a
						href="https://open-meteo.com/"
						target="_blank"
						rel="noopener noreferrer"
						class="relative rounded-sm underline underline-offset-2 hover:text-ink focus-visible:outline-3 focus-visible:outline-ring max-md:after:absolute max-md:after:inset-x-0 max-md:after:top-1/2 max-md:after:h-11 max-md:after:-translate-y-1/2"
					>
						Open-Meteo.com
					</a>
					{expected.after}
				{/if}
			</p>
		{:else if event.actualBy === 'engine'}
			<p class="mt-4 text-sm text-pretty text-ink-soft">
				Read from the {event.watch?.measure === 'rain' ? 'rainfall' : 'soil temperature'}.
			</p>
		{/if}
	{:else}
		<p class="mt-4 text-sm text-pretty text-ink-soft">
			This date comes from your yard profile, so it can't be edited or deleted here.
			<a
				href={resolve('/(app)/settings/yard')}
				class="rounded-sm font-semibold text-ink underline underline-offset-4 hover:decoration-2 focus-visible:outline-3 focus-visible:outline-ring"
			>
				Change it in the yard settings
			</a>
		</p>
	{/if}
{:else if open === 'edit'}
	<EventForm
		day={event.expectedStart}
		{areas}
		{event}
		action={action('updateEvent', 'edit')}
		cancel={href()}
		values={refused?.values}
		errors={refused?.fields}
	/>
{:else}
	<EventCard {event} {today} {areas} {action} {problem} full />
	{#if open === 'delete'}
		<form
			method="POST"
			action={action('deleteEvent', 'delete')}
			aria-label="Delete {event.title}"
			class="mt-4"
			{@attach enhance(submitInPlace)}
			{@attach takeFocus}
		>
			<input type="hidden" name="id" value={event.id} />
			<p class="text-pretty">
				Delete this event for good?
				{#if followers === 1}
					One task follows it, and will keep its dates.
				{:else if followers}
					{followers} tasks follow it, and will keep their dates.
				{:else}
					No tasks follow it.
				{/if}
			</p>
			<div class="mt-3 flex flex-wrap gap-3">
				<Button type="submit" variant="destructive" size="sm">
					Yes, delete <span class="sr-only">{event.title}</span>
				</Button>
				<Button href={href()} size="sm" data-sveltekit-reset={false}>Cancel</Button>
			</div>
		</form>
	{:else}
		<div class="mt-4 flex flex-wrap gap-3">
			<Button href={href('edit')} size="sm" data-sveltekit-reset={false}>
				Edit <span class="sr-only">{event.title}</span>
			</Button>
			<Button href={href('delete')} size="sm" data-sveltekit-reset={false}>
				Delete <span class="sr-only">{event.title}</span>
			</Button>
		</div>
	{/if}
{/if}

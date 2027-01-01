<script lang="ts">
	import { CalendarDate, parseDate, type DateValue } from '@internationalized/date';
	import CalendarIcon from '@lucide/svelte/icons/calendar';
	import { tick } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Calendar, Day } from '#lib/components/ui/calendar/index.ts';
	import * as Field from '#lib/components/ui/field/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import * as Popover from '#lib/components/ui/popover/index.ts';

	type Props = {
		name: string;
		label: string;
		/** 'MM-DD', or '' before one is chosen. */
		value?: string;
		/** The month the calendar opens on when nothing is chosen. */
		startMonth: number;
		/** Where the date can be looked up. */
		lookup: { href: string; text: string };
		error?: string;
	};

	let { name, label, value = $bindable(''), startMonth, lookup, error }: Props = $props();

	const id = $props.id();

	// Only the month and day are kept. The calendar stays inside one leap year, so it has 29 February.
	const YEAR = 2000;
	const first = new CalendarDate(YEAR, 1, 1);
	const last = new CalendarDate(YEAR, 12, 31);

	const inWords = new Intl.DateTimeFormat('en-US', {
		month: 'long',
		day: 'numeric',
		timeZone: 'UTC'
	});
	const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });

	function describe(date: DateValue) {
		return `${monthName.format(date.toDate('UTC'))} ${date.day}`;
	}

	function toDate(monthDay: string): CalendarDate | undefined {
		try {
			return monthDay ? parseDate(`${YEAR}-${monthDay}`) : undefined;
		} catch {
			return undefined;
		}
	}

	const selected = $derived(toDate(value));
	let open = $state(false);
	let placeholder = $state<DateValue>(first);
	let content = $state<HTMLElement | null>(null);

	function openChanged(next: boolean) {
		if (next) placeholder = selected ?? new CalendarDate(YEAR, startMonth, 1);
	}

	/** Starts the keyboard on the chosen day, or the first of the month, not on the arrows. */
	async function focusDay(event: Event) {
		event.preventDefault();
		await tick();
		content?.querySelector<HTMLElement>('[data-bits-day][tabindex="0"]')?.focus();
	}
</script>

<Field.Field data-invalid={error ? true : undefined}>
	<Field.Label id="{id}-label" for="{id}-button">{label}</Field.Label>
	<input type="hidden" {name} {value} />
	<Popover.Root bind:open onOpenChange={openChanged}>
		<Popover.Trigger id="{id}-button">
			{#snippet child({ props })}
				<Button
					{...props}
					class="justify-start"
					aria-labelledby="{id}-label {id}-value"
					aria-describedby={error ? `${id}-error` : undefined}
				>
					<CalendarIcon aria-hidden="true" />
					<span id="{id}-value">
						{selected ? inWords.format(selected.toDate('UTC')) : 'Choose a date'}
					</span>
				</Button>
			{/snippet}
		</Popover.Trigger>
		<Popover.Content
			class="w-auto p-0"
			bind:ref={content}
			onOpenAutoFocus={focusDay}
			aria-label={label}
		>
			<!-- A date each year: no weekdays, no year, and no days from the months either side. -->
			<Calendar
				type="single"
				value={selected}
				onValueChange={(date: DateValue | undefined) => {
					if (date) value = date.toString().slice(5);
					open = false;
				}}
				bind:placeholder
				minValue={first}
				maxValue={last}
				captionLayout="dropdown-months"
				monthFormat="long"
				yearFormat={() => ''}
				calendarLabel={label}
				disableDaysOutsideMonth
				preventDeselect
				class="[&_[data-bits-day][data-outside-month]]:invisible [&_thead]:hidden"
			>
				{#snippet day({ day: date }: { day: DateValue })}
					<Day>
						{#snippet child({ props })}
							<!-- The usual name has a weekday and a year, which mean nothing here. -->
							<div {...props} aria-label={describe(date)}>{date.day}</div>
						{/snippet}
					</Day>
				{/snippet}
			</Calendar>
		</Popover.Content>
	</Popover.Root>
	<noscript>
		<!-- The calendar needs JavaScript. This comes after the hidden field, so it is what is sent. -->
		<Input {name} {value} aria-label="{label}, as month and day" placeholder="MM-DD" />
	</noscript>
	<Field.Description>
		<!-- The whole line is the link, and on a phone it is tall enough to tap. -->
		<a
			href={lookup.href}
			target="_blank"
			rel="external noopener noreferrer"
			class="max-md:flex max-md:min-h-11 max-md:items-center"
		>
			{lookup.text} (opens in a new tab)
		</a>
	</Field.Description>
	{#if error}<Field.Error id="{id}-error">{error}</Field.Error>{/if}
</Field.Field>

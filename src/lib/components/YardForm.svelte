<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import MonthDayPicker from '#lib/components/MonthDayPicker.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Field from '#lib/components/ui/field/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import ZoneMap from '#lib/components/ZoneMap.svelte';
	import ZoneSelect from '#lib/components/ZoneSelect.svelte';
	import type { Yard, YardFormState } from '#lib/schemas/yard.ts';
	import type { Place } from '#lib/server/geo/geocoding.ts';

	type Props = { form: YardFormState | null; yard?: Yard | null };

	let { form, yard }: Props = $props();

	const id = $props.id();

	// Read once: from then on the form holds what the person has typed. After a plain form post the
	// page is new, and this reads what the server sent back.
	const initial: Record<string, string | number | Date> = untrack(() => ({
		...yard,
		...form?.values
	}));
	const text = (name: string) => String(initial[name] ?? '');
	const values = $state({
		name: text('name'),
		query: text('query'),
		placeName: text('placeName'),
		latitude: text('latitude'),
		longitude: text('longitude'),
		timeZone: text('timeZone'),
		hardinessZone: text('hardinessZone'),
		lastSpringFrost: text('lastSpringFrost'),
		firstFallFrost: text('firstFallFrost')
	});

	let places = $state(untrack(() => form?.places));
	let searching = $state(false);
	// Set when place search cannot be reached: the location is then typed.
	let manual = $state(untrack(() => form?.values?.manual === '1'));

	const fields = $derived(form?.fields ?? {});
	const hasPlace = $derived(
		Boolean(values.placeName && values.latitude && values.longitude && values.timeZone)
	);
	const placeMissing = $derived(
		Boolean(fields.placeName || fields.latitude || fields.longitude || fields.timeZone)
	);

	/** A location field as a number, or null unless it holds a whole one: not '-' or '34.'. */
	function degrees(text: string, limit: number): number | null {
		const whole = /^\s*-?(\d+(\.\d+)?|\.\d+)\s*$/.test(text);
		const number = Number(text);
		return whole && Math.abs(number) <= limit ? number : null;
	}

	function readPoint() {
		return {
			latitude: degrees(values.latitude, 90),
			longitude: degrees(values.longitude, 180)
		};
	}

	// Where the map looks. A picked place is there at once. Typed coordinates are read when the
	// typing pauses or the field is left, so that half-typed numbers do not choose a zone.
	let point = $state(untrack(readPoint));

	$effect(() => {
		const next = readPoint();
		if (!manual) {
			point = next;
			return;
		}
		const timer = setTimeout(() => (point = next), 1000);
		return () => clearTimeout(timer);
	});

	let chosen = $state<HTMLElement>();
	let saveButton = $state<HTMLElement | null>(null);

	async function choose(event: Event, place: Place) {
		event.preventDefault();
		values.placeName = [place.name, place.admin1].filter(Boolean).join(', ');
		values.latitude = String(place.latitude);
		values.longitude = String(place.longitude);
		values.timeZone = place.timeZone;
		places = undefined;
		await tick();
		chosen?.focus(); // The button that had the focus is gone.
	}

	/** Enter searches from the search box, and saves from anywhere else. */
	function submitOnEnter(event: KeyboardEvent) {
		const { target } = event;
		if (event.key !== 'Enter' || !(target instanceof HTMLInputElement)) return;
		if (target.name === 'query') return; // The search button is the form's first, so its default.
		event.preventDefault();
		saveButton?.click();
	}

	const manualFields = [
		{ name: 'placeName', label: 'Place name', hint: 'Like Columbia, South Carolina.' },
		{ name: 'latitude', label: 'Latitude', hint: 'Like 34.00.' },
		{ name: 'longitude', label: 'Longitude', hint: 'Like -81.03. West of Greenwich is negative.' },
		{ name: 'timeZone', label: 'Time zone', hint: 'Like America/New_York.' }
	] as const;

	const frostDates = [
		{
			name: 'lastSpringFrost',
			label: 'Average last spring frost',
			startMonth: 3,
			lookup: {
				href: 'https://www.ncei.noaa.gov/news/last-spring-freeze',
				text: "NOAA's map of last spring freeze dates"
			}
		},
		{
			name: 'firstFallFrost',
			label: 'Average first fall frost',
			startMonth: 10,
			lookup: {
				href: 'https://www.ncei.noaa.gov/news/when-expect-first-fall-freeze',
				text: "NOAA's map of first fall freeze dates"
			}
		}
	] as const;
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<form
	method="POST"
	action="?/save"
	novalidate
	onkeydown={submitOnEnter}
	{@attach enhance(({ action, cancel }) => {
		const search = action.search === '?/search';
		if (search) {
			if (searching) return cancel();
			searching = true;
		}
		return async ({ result, update }) => {
			try {
				await update({ reset: false });
				if (result.type !== 'success' && result.type !== 'failure') return;
				const data = result.data as YardFormState | undefined;
				places = data?.places;
				if (data?.values) manual = data.values.manual === '1';
			} finally {
				if (search) searching = false;
			}
		};
	})}
>
	<Field.Group class="gap-5">
		<Field.Field data-invalid={fields.name ? true : undefined}>
			<Field.Label for="{id}-name">Yard name</Field.Label>
			<Input
				id="{id}-name"
				name="name"
				bind:value={values.name}
				required
				aria-invalid={fields.name ? true : undefined}
				aria-describedby={fields.name ? `${id}-name-error` : undefined}
			/>
			{#if fields.name}<Field.Error id="{id}-name-error">{fields.name}</Field.Error>{/if}
		</Field.Field>

		<Field.Set class="gap-3">
			<Field.Legend variant="label">Location</Field.Legend>
			<Field.Field data-invalid={placeMissing ? true : undefined}>
				<Field.Label for="{id}-query">Town or ZIP code</Field.Label>
				<div class="flex gap-2">
					<Input
						id="{id}-query"
						name="query"
						type="search"
						autocomplete="off"
						class="flex-1"
						bind:value={values.query}
						aria-describedby={form?.searchError ? `${id}-search-error` : undefined}
					/>
					<!-- Not `disabled`, which would take the focus away. -->
					<Button type="submit" formaction="?/search" aria-disabled={searching || undefined}>
						{searching ? 'Searching…' : 'Search'}
					</Button>
				</div>
				{#if form?.searchError}
					<Field.Error id="{id}-search-error">{form.searchError}</Field.Error>
				{/if}
			</Field.Field>

			<!-- Always in the page, or some screen readers miss what arrives in it. Empty, it takes no
			     room: `absolute` leaves it out of the gap between its neighbours. -->
			<div role="status" class="text-sm font-semibold empty:absolute">
				{#if manual}
					Place search is not available right now. Type the location instead.
				{:else if places?.length === 0}
					No places match. Try a town name on its own, or a ZIP code.
				{:else if places}
					Pick your place from the list.
				{/if}
			</div>

			{#if places?.length}
				<div>
					<ul class="flex flex-col gap-2">
						{#each places as place, i (i)}
							<li>
								<Button
									type="submit"
									formaction="?/pick"
									name="place"
									value={JSON.stringify(place)}
									class="h-auto min-h-11 w-full flex-wrap justify-start py-1 text-left whitespace-normal"
									onclick={(event: Event) => choose(event, place)}
								>
									{[place.name, place.admin1].filter(Boolean).join(', ')}
									<span class="text-sm font-normal tabular-nums">
										{place.latitude.toFixed(2)}, {place.longitude.toFixed(2)}
									</span>
								</Button>
							</li>
						{/each}
					</ul>
					<p class="mt-2 text-xs text-ink-soft">
						Location data based on GeoNames.
						<!-- Padding makes it taller to tap without moving the lines. -->
						<a
							href="https://open-meteo.com/"
							target="_blank"
							rel="noopener noreferrer"
							class="rounded-sm whitespace-nowrap underline underline-offset-2 focus-visible:outline-3 focus-visible:outline-ring max-md:py-[15px]"
						>
							Place search by Open-Meteo.com
						</a>
					</p>
				</div>
			{/if}

			{#if manual}
				<input type="hidden" name="manual" value="1" />
				{#each manualFields as { name, label, hint } (name)}
					<Field.Field data-invalid={fields[name] ? true : undefined}>
						<Field.Label for="{id}-{name}">{label}</Field.Label>
						<Input
							id="{id}-{name}"
							{name}
							bind:value={values[name]}
							required
							inputmode={name === 'latitude' || name === 'longitude' ? 'text' : undefined}
							onblur={() => (point = readPoint())}
							aria-invalid={fields[name] ? true : undefined}
							aria-describedby="{id}-{name}-hint{fields[name] ? ` ${id}-${name}-error` : ''}"
						/>
						<Field.Description id="{id}-{name}-hint">{hint}</Field.Description>
						{#if fields[name]}
							<Field.Error id="{id}-{name}-error">{fields[name]}</Field.Error>
						{/if}
					</Field.Field>
				{/each}
			{:else}
				{#each manualFields as { name } (name)}
					<input type="hidden" {name} value={values[name]} />
				{/each}
				{#if hasPlace}
					<p
						bind:this={chosen}
						tabindex="-1"
						class="rounded-md border-2 border-ink bg-panel-bar px-3 py-2 text-sm focus-visible:outline-3 focus-visible:outline-ring"
					>
						<span class="block font-bold">{values.placeName}</span>
						<span class="tabular-nums">
							{Number(values.latitude).toFixed(2)}, {Number(values.longitude).toFixed(2)}
						</span>
						· {values.timeZone}
					</p>
				{:else if placeMissing}
					<Field.Error>Search for your town and pick it from the list.</Field.Error>
				{/if}
			{/if}
		</Field.Set>

		<div class="flex flex-col gap-3">
			<ZoneMap
				latitude={point.latitude}
				longitude={point.longitude}
				bind:value={
					() => values.hardinessZone || null, (zone) => (values.hardinessZone = zone ?? '')
				}
			/>
			<ZoneSelect bind:value={values.hardinessZone} error={fields.hardinessZone} />
		</div>

		{#each frostDates as date (date.name)}
			<MonthDayPicker {...date} bind:value={values[date.name]} error={fields[date.name]} />
		{/each}

		<Button type="submit" variant="primary" bind:ref={saveButton}>Save yard</Button>
		<p role="status" class="text-sm font-semibold empty:absolute">
			{#if form?.saved}Yard saved.{/if}
		</p>
	</Field.Group>
</form>

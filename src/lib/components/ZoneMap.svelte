<script lang="ts" module>
	import { geoAlbersUsa, geoConicEqualArea, geoPath } from 'd3-geo';
	import { onMount, untrack } from 'svelte';
	import { feature } from 'topojson-client';
	import type { GeometryCollection, Topology } from 'topojson-specification';
	import { asset } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { zoneAt } from '#lib/geo/zones.ts';

	/** Half zones from cold to warm: slate, frost blue, sage, straw, clay, madder and plum. */
	const colours: Record<string, string> = Object.fromEntries(
		[
			[285, 0.07, 0.56],
			[268, 0.07, 0.64],
			[252, 0.07, 0.71],
			[232, 0.06, 0.77],
			[205, 0.055, 0.82],
			[172, 0.06, 0.81],
			[135, 0.08, 0.81],
			[100, 0.1, 0.86],
			[75, 0.11, 0.79],
			[52, 0.12, 0.71],
			[32, 0.12, 0.62],
			[12, 0.11, 0.53],
			[345, 0.08, 0.44]
		].flatMap(([hue, chroma, lightness], i) => [
			[`${i + 1}a`, `oklch(${lightness + 0.045} ${chroma * 0.85} ${hue})`],
			[`${i + 1}b`, `oklch(${lightness - 0.045} ${chroma} ${hue})`]
		])
	);

	// The whole country, in the map's own units. Alaska and Hawaii sit in the lower left, as
	// `geoAlbersUsa` places them. It has no place for Puerto Rico, which gets one in the lower right.
	const country = { x: 0, y: 0, width: 960, height: 560 };
	const mainland = geoAlbersUsa().scale(1070).translate([480, 250]);
	const puertoRico = geoConicEqualArea()
		.rotate([66, 0])
		.center([0, 18.2])
		.parallels([8, 18])
		.scale(1700)
		.translate([850, 520])
		.clipExtent([
			[805, 495],
			[895, 545]
		]);

	const inPuertoRico = (lon: number, lat: number) => lat > 17 && lat < 19 && lon > -68 && lon < -65;

	function project(lon: number, lat: number) {
		return (inPuertoRico(lon, lat) ? puertoRico : mainland)([lon, lat]);
	}

	/** Each zone's outline, drawn once. Looking closer only changes what of the map is shown. */
	function draw(topology: Topology) {
		const zones = Object.values(topology.objects)[0] as GeometryCollection<{ zone: string }>;
		const paths = [mainland, puertoRico].map((projection) => geoPath(projection).digits(2));
		return feature(topology, zones).features.map((area) => ({
			zone: area.properties.zone,
			d: paths.map((path) => path(area) ?? '').join('')
		}));
	}

	async function fetchMap() {
		const response = await fetch(asset('geo/phz-2023.topo.json'));
		if (!response.ok) throw new Error(`The zone map answered ${response.status}`);
		const topology = (await response.json()) as Topology;
		return { topology, areas: draw(topology) };
	}

	// The data is large, so it is fetched and drawn once, however often a map is shown.
	let shared: ReturnType<typeof fetchMap> | undefined;

	function sharedMap() {
		shared ??= fetchMap().catch((error: unknown) => {
			shared = undefined; // The next map shown tries again.
			throw error;
		});
		return shared;
	}
</script>

<script lang="ts">
	type Props = { latitude: number | null; longitude: number | null; value?: string | null };

	let { latitude, longitude, value = $bindable(null) }: Props = $props();

	let mounted = $state(false);
	let topology = $state.raw<Topology>();
	let areas = $state.raw<ReturnType<typeof draw>>([]);
	let failed = $state(false);
	let wholeCountry = $state(false);
	let pointed = $state<string | null>(null);

	const location = () =>
		latitude === null || longitude === null ? '' : `${latitude},${longitude}`;

	// What the map last saw, to tell a move, and a zone picked by hand, from how things opened.
	let lastLocation = untrack(location);
	let lastValue = untrack(() => value);
	let moved = false;
	let picked = false; // By hand, since the location last changed.
	let fromMap = false; // The zone is one the map suggested.

	// The map's data is large, so it is fetched only where the map is shown, after the page is up.
	onMount(() => {
		mounted = true;
		void load();
	});

	async function load() {
		try {
			const map = await sharedMap();
			areas = map.areas;
			topology = map.topology;
		} catch (error) {
			console.error('The zone map could not be loaded:', error);
			failed = true;
		}
	}

	const suggestion = $derived(
		topology && latitude !== null && longitude !== null
			? zoneAt(topology, longitude, latitude)
			: null
	);

	// The zone at the yard is taken when none is chosen, and when the yard moves. A zone picked by
	// hand since the last move is left alone, even if the map was still loading when it was picked.
	// Otherwise what is chosen stays: a saved zone may rightly differ from the map's.
	$effect(() => {
		const here = location();
		const current = value;
		const zone = suggestion;
		const ready = Boolean(topology);
		untrack(() => {
			if (current !== lastValue) {
				lastValue = current;
				picked = true;
				fromMap = false;
			}
			if (here && here !== lastLocation) {
				moved ||= lastLocation !== '';
				picked = false;
				lastLocation = here;
			}
			if (!ready || !here || picked) return;
			if (zone ? !current || moved : fromMap) {
				value = lastValue = zone;
				fromMap = zone !== null;
			}
			moved = false;
		});
	});

	const marker = $derived(
		latitude === null || longitude === null ? null : project(longitude, latitude)
	);

	/** About 6 degrees across, with the yard in the middle. */
	const nearby = $derived.by(() => {
		if (!marker || latitude === null || longitude === null) return null;
		const south = project(longitude, latitude - 0.5);
		const north = project(longitude, latitude + 0.5);
		if (!south || !north) return null;
		const width = 6 * Math.hypot(north[0] - south[0], north[1] - south[1]);
		const height = width * 0.75;
		return { x: marker[0] - width / 2, y: marker[1] - height / 2, width, height };
	});

	const view = $derived((!wholeCountry && nearby) || country);
	// Seen whole, the zones are so finely cut that lines drawn as for a close look would bury them.
	const far = $derived(view === country);

	const outline = (zone: string | null) => areas.find((area) => area.zone === zone)?.d;

	function zoneOf(event: Event) {
		return (event.target as Element).getAttribute('data-zone');
	}
</script>

{#if mounted}
	<div class="flex flex-col gap-2">
		<div role="status" class="text-sm font-semibold empty:absolute">
			{#if failed}
				The zone map could not be loaded. Choose your zone from the list.
			{/if}
		</div>

		{#if !failed}
			<div
				class="relative aspect-4/3 overflow-hidden rounded-md border-2 border-ink bg-[oklch(0.93_0.012_230)]"
			>
				{#if areas.length}
					<!-- For pointer and touch only. The list below the map does the same from the keyboard
					     and for screen readers, so the shapes are neither tab stops nor announced. -->
					<svg
						data-testid="zone-map"
						aria-hidden="true"
						class="size-full cursor-pointer select-none"
						viewBox="{view.x} {view.y} {view.width} {view.height}"
						onclick={(event) => {
							const zone = zoneOf(event);
							if (!zone) return;
							value = pointed = zone;
							// The suggested zone is a pick too, though clicking it may change nothing.
							picked = true;
							fromMap = false;
						}}
						onpointermove={(event) => (pointed = zoneOf(event))}
						onpointerleave={(event) => {
							if (event.pointerType === 'mouse') pointed = null;
						}}
						onpointercancel={() => (pointed = null)}
					>
						<g
							class={far ? 'stroke-ink/30 stroke-[0.25]' : 'stroke-ink/45 stroke-[0.75]'}
							stroke-linejoin="round"
						>
							{#each areas as { zone, d } (zone)}
								<path
									data-zone={zone}
									{d}
									fill={colours[zone]}
									vector-effect="non-scaling-stroke"
								/>
							{/each}
						</g>
						<g class="pointer-events-none fill-none" stroke-linejoin="round">
							{#if suggestion && suggestion !== value}
								<path
									d={outline(suggestion)}
									class={['stroke-ink', far ? 'stroke-[0.75]' : 'stroke-[1.5]']}
									stroke-dasharray="4 3"
									vector-effect="non-scaling-stroke"
								/>
							{/if}
							{#if value}
								{#if !far}
									<path
										d={outline(value)}
										class="stroke-white stroke-[4.5]"
										vector-effect="non-scaling-stroke"
									/>
								{/if}
								<path
									d={outline(value)}
									class={['stroke-ink', far ? 'stroke-1' : 'stroke-2']}
									vector-effect="non-scaling-stroke"
								/>
							{/if}
						</g>
						{#if marker}
							<g class="pointer-events-none" transform="translate({marker[0]} {marker[1]})">
								<circle r={view.width / 36} class="fill-white" />
								<circle r={view.width / 52} class="fill-ink" />
								<circle r={view.width / 160} class="fill-primary" />
							</g>
						{/if}
					</svg>
					{#if pointed}
						<p
							class="pointer-events-none absolute top-2 left-2 rounded-md border-2 border-ink bg-panel px-2 py-0.5 text-sm font-bold"
						>
							Zone {pointed}
						</p>
					{/if}
				{:else}
					<p class="grid size-full place-items-center text-sm font-semibold">
						Loading the zone map…
					</p>
				{/if}
			</div>

			<div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
				<div class="text-sm">
					<p class="flex items-center gap-2 font-bold">
						{#if value}
							<span
								class="size-4 rounded-sm border-2 border-ink"
								style:background-color={colours[value]}
							></span>
							Chosen zone: {value}
						{:else}
							No zone chosen yet
						{/if}
					</p>
					{#if suggestion}<p>At your yard: zone {suggestion}</p>{/if}
				</div>
				{#if nearby}
					<Button size="sm" onclick={() => (wholeCountry = !wholeCountry)}>
						{wholeCountry ? 'Zoom to your yard' : 'Show whole country'}
					</Button>
				{/if}
			</div>

			<p class="text-pretty">
				Simplified from PRISM Group, Oregon State University data. This is not the official USDA
				Plant Hardiness Zone Map.
			</p>
			<p class="text-xs text-ink-soft">
				Source:
				<a
					href="https://prism.oregonstate.edu"
					target="_blank"
					rel="external noopener noreferrer"
					class="underline underline-offset-2 focus-visible:outline-3 focus-visible:outline-ring max-md:py-[15px]"
				>
					PRISM Group, Oregon State University
				</a>
				(opens in a new tab), accessed 31 Dec 2026.
			</p>
		{/if}
	</div>
{/if}

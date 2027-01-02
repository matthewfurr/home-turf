<script lang="ts">
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { resolve } from '$app/paths';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import { formatDate, type PlainDate } from '#lib/dates.ts';

	type Props = {
		date: PlainDate;
		/** USDA hardiness zone, such as '8a'. */
		zone?: string;
		/** The latest soil temperature, already formatted, the day it is for and who gave it. */
		soil?: { temperature: string; date: PlainDate; source: 'open-meteo' | 'agromonitoring' };
		user?: { name: string };
	};

	let { date, zone, soil, user }: Props = $props();

	let signOutForm = $state<HTMLFormElement>();
	// Naming who gave the reading makes the bar too long for one line on a tablet.
	const keyed = $derived(soil?.source === 'agromonitoring');

	const dateFormat = new Intl.DateTimeFormat('en-US', {
		weekday: 'short',
		month: 'short',
		day: 'numeric',
		timeZone: 'UTC'
	});
</script>

<header
	class="flex min-h-14 items-center gap-x-2 border-b-2 border-ink bg-panel px-3 py-1.5 md:min-h-12 md:gap-x-4 md:px-4 md:py-0"
>
	<a
		href={resolve('/(app)/home')}
		class="mr-auto flex min-h-11 shrink-0 items-center gap-2 rounded-md font-display text-xl leading-none font-extrabold whitespace-nowrap focus-visible:outline-3 focus-visible:outline-ring"
	>
		<img src="/icons/favicon.svg" alt="" width="34" height="34" />
		Home Turf
	</a>
	<!-- A short line each on a phone, where they would not fit beside the name. -->
	<!-- With a source to name, a tablet gets two lines: the list takes the room left over, an empty
	     full-width line ends the first, and what comes after it starts without a dot. -->
	<ul
		class={[
			"flex min-w-0 flex-wrap justify-end gap-x-2 text-sm font-semibold text-ink-soft tabular-nums max-md:flex-col max-md:items-end max-md:text-xs/3.5 min-[374px]:shrink-0 min-[374px]:whitespace-nowrap md:[&>li+li]:before:mr-2 md:[&>li+li]:before:content-['·']",
			keyed &&
				"md:max-lg:grow md:max-lg:basis-0 md:max-lg:after:order-1 md:max-lg:after:basis-full md:max-lg:after:content-['']"
		]}
	>
		<li><time datetime={date}>{dateFormat.format(new Date(date))}</time></li>
		{#if zone}<li>Zone {zone}</li>{/if}
		{#if soil}
			<li>Soil {soil.temperature}, {formatDate(soil.date, date)}</li>
			{#if keyed}
				<li class="md:max-lg:order-2 md:max-lg:before:content-none!">From Agromonitoring</li>
			{/if}
			<li class={[keyed && 'md:max-lg:order-2']}>
				<!-- Open-Meteo's license asks for this link wherever its data is used, and the forecast,
				     past years and rain come from there whoever gave this reading. On a phone the area to
				     tap reaches up over the lines above, which do nothing when tapped. -->
				<a
					href="https://open-meteo.com/"
					target="_blank"
					rel="noopener noreferrer"
					class="relative rounded-sm underline underline-offset-2 hover:text-ink focus-visible:outline-3 focus-visible:outline-ring max-md:after:absolute max-md:after:inset-x-0 max-md:after:-bottom-1 max-md:after:h-11"
				>
					<span class="sr-only">Weather data by </span>Open-Meteo.com
				</a>
			</li>
		{/if}
	</ul>
	{#if user}
		<!-- The menu closes, and takes its items with it, before a form inside it could be sent. -->
		<form method="POST" action={resolve('/(app)/logout')} bind:this={signOutForm} hidden></form>
		<DropdownMenu.Root>
			<DropdownMenu.Trigger
				class="flex min-h-11 min-w-11 items-center justify-end gap-1 rounded-md text-sm font-bold focus-visible:outline-3 focus-visible:outline-ring max-[373px]:shrink-0"
			>
				<span class="max-w-24 truncate max-[374px]:max-w-10 md:max-w-48">{user.name}</span>
				<ChevronDownIcon class="size-4 shrink-0" strokeWidth={3} aria-hidden="true" />
			</DropdownMenu.Trigger>
			<DropdownMenu.Content align="end">
				<DropdownMenu.Item onSelect={() => signOutForm?.requestSubmit()}>
					Sign out
				</DropdownMenu.Item>
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	{/if}
</header>

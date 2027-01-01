<script lang="ts">
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { resolve } from '$app/paths';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import { diffDays, formatDate, type PlainDate } from '#lib/dates.ts';

	type Props = {
		date: PlainDate;
		/** USDA hardiness zone, such as '8a'. */
		zone?: string;
		/** The latest soil temperature, already formatted, and the day it is for. */
		soil?: { temperature: string; date: PlainDate };
		user?: { name: string };
	};

	let { date, zone, soil, user }: Props = $props();

	let signOutForm = $state<HTMLFormElement>();

	const soilDate = $derived(soil && formatDate(soil.date, date));
	// An old reading says so without being hovered over.
	const soilIsOld = $derived(soil !== undefined && diffDays(soil.date, date) > 2);

	const dateFormat = new Intl.DateTimeFormat('en-US', {
		weekday: 'short',
		month: 'short',
		day: 'numeric',
		timeZone: 'UTC'
	});
</script>

<header
	class="flex min-h-14 items-center gap-x-2 border-b-2 border-ink bg-panel px-3 md:min-h-12 md:gap-x-4 md:px-4"
>
	<a
		href={resolve('/(app)/home')}
		class="mr-auto flex min-h-11 shrink-0 items-center gap-2 rounded-md font-display text-xl leading-none font-extrabold whitespace-nowrap focus-visible:outline-3 focus-visible:outline-ring"
	>
		<img src="/icons/favicon.svg" alt="" width="34" height="34" />
		Home Turf
	</a>
	<!-- A short line each on a phone, where the three would not fit beside the name. -->
	<ul
		class="flex min-w-0 flex-wrap justify-end gap-x-2 text-sm font-semibold text-ink-soft tabular-nums max-md:flex-col max-md:items-end max-md:text-xs md:[&>li+li]:before:mr-2 md:[&>li+li]:before:content-['·']"
	>
		<li><time datetime={date}>{dateFormat.format(new Date(date))}</time></li>
		{#if zone}<li>Zone {zone}</li>{/if}
		{#if soil}
			<li title="Soil temperature on {soilDate}">
				Soil {soil.temperature}{#if soilIsOld}&nbsp;· {soilDate}{/if}
			</li>
		{/if}
	</ul>
	{#if user}
		<!-- The menu closes, and takes its items with it, before a form inside it could be sent. -->
		<form method="POST" action={resolve('/(app)/logout')} bind:this={signOutForm} hidden></form>
		<DropdownMenu.Root>
			<DropdownMenu.Trigger
				class="flex min-h-11 min-w-11 shrink-0 items-center justify-end gap-1 rounded-md text-sm font-bold focus-visible:outline-3 focus-visible:outline-ring"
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

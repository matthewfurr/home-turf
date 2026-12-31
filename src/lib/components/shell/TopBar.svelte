<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PlainDate } from '#lib/dates.ts';

	type Props = {
		date: PlainDate;
		/** USDA hardiness zone, such as '8a'. */
		zone?: string;
		/** The latest soil temperature, already formatted. */
		soil?: string;
		user?: { name: string };
	};

	let { date, zone, soil, user }: Props = $props();

	const dateFormat = new Intl.DateTimeFormat('en-US', {
		weekday: 'short',
		month: 'short',
		day: 'numeric',
		timeZone: 'UTC'
	});
</script>

<header
	class="flex min-h-14 items-center gap-x-4 border-b-2 border-ink bg-panel px-3 md:min-h-12 md:px-4"
>
	<a
		href={resolve('/(app)/home')}
		class="mr-auto flex min-h-11 items-center gap-2 rounded-md font-display text-xl leading-none font-extrabold focus-visible:outline-3 focus-visible:outline-ring"
	>
		<img src="/icons/favicon.svg" alt="" width="34" height="34" />
		Home Turf
	</a>
	<ul
		class="flex flex-wrap justify-end gap-x-2 text-sm font-semibold text-ink-soft tabular-nums [&>li+li]:before:mr-2 [&>li+li]:before:content-['·']"
	>
		<li><time datetime={date}>{dateFormat.format(new Date(date))}</time></li>
		{#if zone}<li>Zone {zone}</li>{/if}
		{#if soil}<li>Soil {soil}</li>{/if}
	</ul>
	{#if user}<span class="text-sm font-bold">{user.name}</span>{/if}
</header>

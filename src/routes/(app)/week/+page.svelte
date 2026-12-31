<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { afterNavigate } from '$app/navigation';
	import EventCard from '#lib/components/EventCard.svelte';
	import TaskForm from '#lib/components/TaskForm.svelte';
	import TaskRow from '#lib/components/TaskRow.svelte';
	import ToolWindow from '#lib/components/shell/ToolWindow.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { formatDateRange } from '#lib/dates.ts';
	import type { TaskPanel } from '#lib/page-address.ts';
	import { tools } from '#lib/shell/tools.ts';
	import { areaLooks } from '#lib/tasks/area-looks.ts';
	import { isOverdue } from '#lib/tasks/due-text.ts';
	import { readAddress, weekAction, weekHref, type WeekAddress } from './address';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const tool = tools.find(({ id }) => id === 'week')!;

	const lists = $derived({
		due: {
			label: 'Due now',
			tasks: data.dueNow,
			empty: 'Nothing due. Enjoy the yard.'
		},
		coming: {
			label: 'Coming up',
			tasks: data.comingUp,
			empty: 'Nothing starts in the next 14 days.'
		},
		done: {
			label: 'Done',
			tasks: data.recent,
			empty: 'Nothing done or skipped in the last 14 days.'
		}
	});
	const list = $derived(data.address.list);
	const { label, tasks, empty } = $derived(lists[list]);
	const overdue = $derived(tasks.filter((task) => isOverdue(task, data.today)).length);
	const summary = $derived(
		{
			due: `${tasks.length} ${tasks.length === 1 ? 'thing' : 'things'} to do${overdue ? `, ${overdue} overdue` : ''}`,
			coming: 'Starting in the next 14 days',
			done: 'Done or skipped in the last 14 days'
		}[list]
	);

	/** The lists as they are, with no form open. */
	const here = $derived<WeekAddress>({ list, area: data.address.area });

	// Archived areas are offered only while they are what is shown.
	const areaChoices = $derived(
		data.areas.filter((a) => !a.archivedAt || a.id === data.address.area)
	);

	const message = $derived.by(() => {
		if (form?.message) return form.message;
		if (!data.saved || refused) return '';
		const { title, dueStart, dueEnd } = data.saved;
		return `“${title}” is saved, due ${formatDateRange(dueStart, dueEnd, data.today)}.`;
	});

	// A refusal is shown where it was asked for. Here, if that is no longer on the page.
	const refused = $derived.by(() => {
		if (form?.refused) return form.refused;
		const problem = form?.problem;
		return data.events.some(({ id }) => id === problem?.event) ? undefined : problem?.message;
	});

	let heading = $state<HTMLElement>();
	let eventsHeading = $state<HTMLElement>();
	const focusHeading = () => heading?.focus({ preventScroll: true });

	function bringIntoView(node: HTMLElement) {
		node.scrollIntoView({ block: 'nearest' });
	}

	// Closing a form puts the keyboard back on what opened it, if that is still here.
	afterNavigate(({ from, to }) => {
		if (!from || from.route.id !== to?.route.id || data.address.add || data.address.open) return;
		const { add, open } = readAddress(from.url.searchParams);
		const opener = add ? 'add-task' : open && `task-${open.task}-menu`;
		if (opener) (document.getElementById(opener) ?? heading)?.focus();
	});

	const navClass =
		'flex min-h-11 items-center gap-2 rounded-md border-2 border-transparent px-3 font-display font-bold hover:bg-panel-bar focus-visible:outline-3 focus-visible:outline-ring md:min-h-10';
</script>

<svelte:head><title>{tool.label} · Home Turf</title></svelte:head>

<!-- Addresses come resolved from `weekHref`, which the linter cannot see. -->
<!-- eslint-disable svelte/no-navigation-without-resolve -->
<ToolWindow title={tool.label} art={tool.art}>
	<div class="flex flex-col gap-5 md:-m-6 md:min-h-100 md:flex-row md:gap-0">
		<div class="md:w-48 md:shrink-0 md:border-r-2 md:border-line md:px-3 md:py-5">
			<nav aria-label="Lists">
				<ul class="grid grid-cols-3 gap-1 md:grid-cols-1">
					{#each Object.entries(lists) as [key, { label, tasks }] (key)}
						<li>
							<a
								href={weekHref({ ...here, list: key as WeekAddress['list'] })}
								aria-current={key === list ? 'page' : undefined}
								class={[
									navClass,
									'justify-center max-md:gap-1.5 max-md:px-1 max-md:text-[15px] md:justify-between',
									'aria-[current=page]:border-ink aria-[current=page]:bg-tan'
								]}
							>
								{label}
								<span class="text-sm text-ink-soft tabular-nums">{tasks.length}</span>
							</a>
						</li>
					{/each}
				</ul>
			</nav>

			{#if areaChoices.length}
				<nav aria-labelledby="areas-heading" class="mt-3 md:mt-5">
					<h2
						id="areas-heading"
						class="mb-1 px-3.5 text-sm font-semibold text-ink-soft max-md:sr-only"
					>
						Areas
					</h2>
					<!-- One line that scrolls sideways on a phone, so the tasks stay near the top. -->
					<ul
						class="-mx-4 flex gap-1.5 overflow-x-auto px-4 py-1 md:mx-0 md:flex-col md:gap-1 md:overflow-visible md:p-0"
					>
						{#each [undefined, ...areaChoices] as area (area?.id)}
							<li class="max-md:shrink-0">
								<a
									href={weekHref({ ...here, area: area?.id })}
									aria-current={area?.id === data.address.area ? 'true' : undefined}
									class={[
										navClass,
										'max-md:max-w-56 max-md:border-line',
										'aria-[current=true]:border-ink aria-[current=true]:bg-tan'
									]}
								>
									{#if area}
										<span
											class={[
												'size-3 shrink-0 rounded-full border-[1.5px] border-ink',
												areaLooks[area.kind].dot
											]}
											aria-hidden="true"
										></span>
										<span class="min-w-0 truncate">{area.name}</span>
									{:else}
										All areas
									{/if}
								</a>
							</li>
						{/each}
					</ul>
				</nav>
			{/if}
		</div>

		{#if data.address.add}
			<section aria-labelledby="add-heading" class="min-w-0 flex-1 md:p-6">
				<h2 id="add-heading" class="mb-5 font-display text-2xl leading-tight font-extrabold">
					Add a task
				</h2>
				<div class="max-w-4xl">
					<TaskForm
						today={data.today}
						areas={data.areas}
						events={data.eventChoices}
						action={weekAction('create', { ...here, add: true })}
						preview={weekAction('preview', { ...here, add: true })}
						cancel={weekHref(here)}
						values={{ areaId: data.address.area ?? '', ...form?.values }}
						errors={form?.fields}
					/>
				</div>
			</section>
		{:else}
			<div class="flex min-w-0 flex-1 flex-col gap-8 md:p-6 xl:flex-row xl:gap-6">
				<section aria-labelledby="list-heading" class="min-w-0 xl:flex-1">
					<div class="mb-4 flex items-start justify-between gap-3">
						<div>
							<h2
								bind:this={heading}
								id="list-heading"
								tabindex="-1"
								class="rounded-sm font-display text-2xl leading-tight font-extrabold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring"
							>
								{label}
							</h2>
							{#if tasks.length}
								<p class="mt-0.5 text-sm font-semibold text-ink-soft">{summary}</p>
							{/if}
						</div>
						<Button
							id="add-task"
							variant="primary"
							href={weekHref({ ...here, add: true })}
							data-sveltekit-reset={false}
						>
							<PlusIcon strokeWidth={3} aria-hidden="true" />
							Add a task
						</Button>
					</div>

					{#if refused}
						<p
							role="alert"
							class="mb-4 flex items-start gap-2 rounded-lg border-2 border-danger px-3 py-2 text-sm font-semibold wrap-anywhere text-danger-edge"
							{@attach bringIntoView}
						>
							<TriangleAlertIcon
								class="mt-0.5 size-4 shrink-0"
								strokeWidth={2.5}
								aria-hidden="true"
							/>
							{refused}
						</p>
					{/if}

					<!-- Always here, so that a screen reader hears what is put in it. -->
					<div role="status">
						{#if message}
							<p
								class="mb-4 flex items-start gap-2 rounded-lg bg-done/25 px-3 py-2 text-sm font-semibold wrap-anywhere"
							>
								<CheckIcon class="mt-0.5 size-4 shrink-0" strokeWidth={3} aria-hidden="true" />
								{message}
							</p>
						{/if}
					</div>

					{#if tasks.length}
						<ul class="flex flex-col gap-2.5">
							{#each tasks as task (task.id)}
								<TaskRow
									{task}
									today={data.today}
									areas={data.areas}
									action={(name: string, open?: TaskPanel) =>
										weekAction(name, {
											...here,
											open: open && { task: task.id, panel: open }
										})}
									href={(open?: TaskPanel) =>
										weekHref({ ...here, open: open && { task: task.id, panel: open } })}
									open={data.address.open?.task === task.id ? data.address.open.panel : undefined}
									refused={form?.task === task.id ? form : undefined}
									onmarked={focusHeading}
								/>
							{/each}
						</ul>
					{:else}
						<div class="flex flex-col items-center gap-4 py-8 text-center">
							<img
								src={list === 'due' ? '/art/yard-chair.svg' : tool.art}
								alt=""
								width="128"
								height="128"
								class="size-32"
							/>
							<p class="max-w-sm text-lg font-semibold text-pretty">{empty}</p>
						</div>
					{/if}
				</section>

				<section aria-labelledby="events-heading" class="xl:w-76 xl:shrink-0">
					<h2
						bind:this={eventsHeading}
						id="events-heading"
						tabindex="-1"
						class="mb-3 rounded-sm font-display text-lg font-extrabold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring xl:mt-1"
					>
						Happening around now
					</h2>
					{#if data.events.length}
						<div class="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-1">
							{#each data.events as event (event.id)}
								<EventCard
									{event}
									today={data.today}
									areas={data.areas}
									action={(name: string) => weekAction(name, here)}
									problem={form?.problem?.event === event.id ? form.problem : undefined}
									onleft={() => eventsHeading?.focus()}
								/>
							{/each}
						</div>
					{:else}
						<p class="text-sm text-ink-soft">Nothing within a week of today.</p>
					{/if}
				</section>
			</div>
		{/if}
	</div>
</ToolWindow>

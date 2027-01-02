<script lang="ts">
	import ClockAlertIcon from '@lucide/svelte/icons/clock-alert';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import HandIcon from '@lucide/svelte/icons/hand';
	import SparklesIcon from '@lucide/svelte/icons/sparkles';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import * as Field from '#lib/components/ui/field/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import type { PlainDate } from '#lib/dates.ts';
	import type { TaskPanel } from '#lib/page-address.ts';
	import type { Area } from '#lib/server/services/areas.ts';
	import type { Task } from '#lib/server/services/tasks.ts';
	import { submitInPlace } from '#lib/submit-in-place.ts';
	import { areaLooks } from '#lib/tasks/area-looks.ts';
	import { isLate, progressText, statusText } from '#lib/tasks/due-text.ts';
	import TaskForm from './TaskForm.svelte';

	type Props = {
		task: Task;
		today: PlainDate;
		areas: Area[];
		/** Where a form of this name posts to. */
		action: (
			name: 'complete' | 'skip' | 'reopen' | 'update' | 'reschedule' | 'delete',
			open?: TaskPanel
		) => string;
		/** The address of the page with one of this task's forms open, or with none. */
		href: (open?: TaskPanel) => string;
		/** The form that is open. */
		open?: TaskPanel;
		/** What the server refused in it. */
		refused?: { values?: Record<string, string>; fields?: Record<string, string> };
		/** The task has been marked, and may have left the list along with the keyboard's place in it. */
		onmarked?: () => void;
	};

	let { task, today, areas, action, href, open, refused, onmarked }: Props = $props();

	const id = $props.id();
	const area = $derived(areas.find((a) => a.id === task.areaId));
	const due = $derived(statusText(task, today));
	const overdue = $derived(isLate(task, today));
	const progress = $derived(task.occurrence ? progressText(task.occurrence) : '');

	let skipForm = $state<HTMLFormElement>();
	// A chosen form takes the keyboard. Closing the menu must not take it back.
	let opening = false;

	// A step's task has its title and area from its program, and cannot be deleted.
	const panels = $derived(
		[
			{ panel: 'reschedule', label: 'Reschedule' },
			{ panel: 'edit', label: task.occurrence ? 'Edit notes' : 'Edit' },
			{ panel: 'delete', label: 'Delete' }
		].filter(({ panel }) => !(task.occurrence && panel === 'delete')) as {
			panel: TaskPanel;
			label: string;
		}[]
	);
	// An address can ask for a form that this task does not have.
	const shown = $derived(panels.find(({ panel }) => panel === open)?.panel);

	const mark: SubmitFunction = () => {
		return async ({ update }) => {
			// Refused or not, the lists have to show how things stand.
			await update({ navigate: false, refreshAll: true });
			onmarked?.();
		};
	};

	/** Starts the keyboard on the first date, or, before deleting, on the way out. */
	function takeFocus(form: HTMLFormElement) {
		form.querySelector<HTMLElement>('input:not([type=hidden]), a')?.focus({ preventScroll: true });
	}
</script>

<li class="rounded-lg border-2 border-line bg-plain p-3">
	<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
		<img
			src={area ? areaLooks[area.kind].art : '/art/yard-can.svg'}
			alt=""
			width="48"
			height="48"
			class="size-12 shrink-0 self-start"
		/>
		<div class="min-w-0 flex-1 basis-48">
			<h3 class="leading-snug font-bold text-pretty wrap-anywhere">{task.title}</h3>
			<ul class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-soft">
				{#if area}
					<li
						class="flex max-w-full items-center gap-1.5 rounded-full border border-plain-edge bg-panel-bar px-2 py-px text-xs font-bold text-ink"
					>
						<span
							class={['size-2.5 shrink-0 rounded-full border border-ink', areaLooks[area.kind].dot]}
							aria-hidden="true"
						></span>
						<span class="truncate">{area.name}</span>
					</li>
				{/if}
				{#if task.status !== 'todo'}
					<li>{due}</li>
				{:else if overdue}
					<li class="flex items-center gap-1 font-bold text-danger-edge">
						<ClockAlertIcon class="size-3.5" strokeWidth={2.5} aria-hidden="true" />
						<span class="inline-block first-letter:uppercase">{due}</span>
					</li>
				{:else}
					<li class="font-semibold text-ink first-letter:uppercase">{due}</li>
				{/if}
				{#if progress}
					<li>{progress}</li>
				{/if}
				{#if task.origin === 'ai'}
					<li class="flex items-center gap-1">
						<SparklesIcon class="size-3.5" aria-hidden="true" />
						AI-suggested
					</li>
				{/if}
				{#if task.anchor && task.pinned}
					<li class="flex items-center gap-1">
						<HandIcon class="size-3.5" aria-hidden="true" />
						Rescheduled by hand
					</li>
				{/if}
				{#if task.sourceUrl}
					<li>
						<!-- eslint-disable svelte/no-navigation-without-resolve -->
						<a
							href={task.sourceUrl}
							target="_blank"
							rel="noopener noreferrer"
							class="-my-3 inline-flex min-h-11 items-center gap-1 rounded-sm underline underline-offset-4 hover:text-ink hover:decoration-2 focus-visible:outline-3 focus-visible:outline-ring md:-my-1 md:min-h-7"
						>
							Source
							<span class="sr-only">for {task.title} (opens in a new tab)</span>
							<ExternalLinkIcon class="size-3.5" aria-hidden="true" />
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					</li>
				{/if}
			</ul>
			{#if task.notes && shown !== 'edit'}
				<p class="mt-1.5 max-w-prose text-sm wrap-anywhere whitespace-pre-line text-ink-soft">
					{task.notes}
				</p>
			{/if}
		</div>

		<div class="ml-auto flex items-center gap-2 pb-1">
			{#if task.occurrence}
				<!-- eslint-disable svelte/no-navigation-without-resolve -->
				<Button href={task.occurrence.href} size="sm">
					Open <span class="sr-only">{task.title}</span>
				</Button>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			{/if}
			{#if task.status === 'todo'}
				<form method="POST" action={action('complete')} {@attach enhance(mark)}>
					<input type="hidden" name="id" value={task.id} />
					<Button type="submit" variant="done" size="sm">
						Done <span class="sr-only">with {task.title}</span>
					</Button>
				</form>
				<!-- The menu closes, and takes its items with it, before a form inside it could be sent. -->
				<form
					id="{id}-skip"
					method="POST"
					action={action('skip')}
					bind:this={skipForm}
					hidden
					{@attach enhance(mark)}
				>
					<input type="hidden" name="id" value={task.id} />
				</form>
				<DropdownMenu.Root>
					<DropdownMenu.Trigger id="task-{task.id}-menu">
						{#snippet child({ props })}
							<Button {...props} size="sm" class="px-2 noscript:hidden">
								<EllipsisIcon strokeWidth={3} aria-hidden="true" />
								<span class="sr-only">More for {task.title}</span>
							</Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content
						align="end"
						sideOffset={8}
						class="w-40"
						onCloseAutoFocus={(e: Event) => {
							if (opening) e.preventDefault();
							opening = false;
						}}
					>
						<DropdownMenu.Item onSelect={() => skipForm?.requestSubmit()}>Skip</DropdownMenu.Item>
						{#each panels as { panel, label } (panel)}
							{#if panel === 'delete'}<DropdownMenu.Separator />{/if}
							<DropdownMenu.Item
								variant={panel === 'delete' ? 'destructive' : 'default'}
								onSelect={() => (opening = true)}
							>
								{#snippet child({ props })}
									<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
									<a {...props} href={href(panel)} data-sveltekit-reset={false}>{label}</a>
								{/snippet}
							</DropdownMenu.Item>
						{/each}
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			{:else}
				<form method="POST" action={action('reopen')} {@attach enhance(mark)}>
					<input type="hidden" name="id" value={task.id} />
					<Button type="submit" size="sm">
						Reopen <span class="sr-only">{task.title}</span>
					</Button>
				</form>
			{/if}
		</div>
	</div>

	{#if task.status === 'todo'}
		<noscript>
			<!-- What the menu holds, for a browser that cannot open it. -->
			<div class="mt-3 flex flex-wrap gap-3">
				<Button type="submit" form="{id}-skip" size="sm">
					Skip <span class="sr-only">{task.title}</span>
				</Button>
				{#each panels as { panel, label } (panel)}
					<Button href={href(panel)} size="sm">
						{label} <span class="sr-only">{task.title}</span>
					</Button>
				{/each}
			</div>
		</noscript>

		{#if shown}
			<div class="mt-3 border-t-2 border-line pt-3">
				{#if shown === 'edit'}
					<TaskForm
						{today}
						{areas}
						{task}
						action={action('update', 'edit')}
						cancel={href()}
						values={refused?.values}
						errors={refused?.fields}
					/>
				{:else if shown === 'reschedule'}
					{const errors = $derived(refused?.fields ?? {})}
					{const values = $derived(refused?.values ?? task)}
					<form
						method="POST"
						action={action('reschedule', 'reschedule')}
						novalidate
						aria-label="Reschedule {task.title}"
						{@attach enhance(submitInPlace)}
						{@attach takeFocus}
					>
						<input type="hidden" name="id" value={task.id} />
						<div class="grid max-w-md grid-cols-2 items-start gap-4">
							{#each [{ name: 'dueStart', label: 'Start' }, { name: 'dueEnd', label: 'End' }] as const as { name, label } (name)}
								<Field.Field data-invalid={errors[name] ? true : undefined}>
									<Field.Label for="{id}-{name}">{label}</Field.Label>
									<Input
										id="{id}-{name}"
										type="date"
										{name}
										value={values[name]}
										aria-invalid={errors[name] ? true : undefined}
										aria-describedby={errors[name] ? `${id}-${name}-error` : undefined}
									/>
									{#if errors[name]}
										<Field.Error id="{id}-{name}-error">{errors[name]}</Field.Error>
									{/if}
								</Field.Field>
							{/each}
						</div>
						{#if task.anchor && !task.pinned}
							<p class="mt-3 max-w-prose text-sm text-pretty text-ink-soft">
								These dates follow an event. Once you set your own, they stay put when the event
								moves.
							</p>
						{/if}
						<div class="mt-4 flex flex-wrap gap-3">
							<Button type="submit" size="sm">
								Reschedule <span class="sr-only">{task.title}</span>
							</Button>
							<Button href={href()} size="sm" data-sveltekit-reset={false}>Cancel</Button>
						</div>
					</form>
				{:else}
					<form
						method="POST"
						action={action('delete', 'delete')}
						aria-label="Delete {task.title}"
						{@attach enhance(submitInPlace)}
						{@attach takeFocus}
					>
						<input type="hidden" name="id" value={task.id} />
						<p class="max-w-prose text-pretty">
							Delete this task for good? To only leave it out this time, skip it.
						</p>
						<div class="mt-3 flex flex-wrap gap-3">
							<Button type="submit" variant="destructive" size="sm">
								Yes, delete <span class="sr-only">{task.title}</span>
							</Button>
							<Button href={href()} size="sm" data-sveltekit-reset={false}>Cancel</Button>
						</div>
					</form>
				{/if}
			</div>
		{/if}
	{/if}
</li>

<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import ClockAlertIcon from '@lucide/svelte/icons/clock-alert';
	import SkipForwardIcon from '@lucide/svelte/icons/skip-forward';
	import type { TaskStatus } from '#lib/server/services/tasks.ts';

	let { status, overdue = false }: { status: TaskStatus; overdue?: boolean } = $props();
</script>

<!-- How a task stands, as a small sign with a shape of its own. The words are up to what is beside it. -->
{#if status === 'done'}
	<CheckIcon class="size-3.5 shrink-0 text-done-edge" strokeWidth={3.5} aria-hidden="true" />
{:else if status === 'skipped'}
	<SkipForwardIcon class="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
{:else if overdue}
	<ClockAlertIcon
		class="size-3.5 shrink-0 text-danger-edge"
		strokeWidth={2.75}
		aria-hidden="true"
	/>
{:else}
	<span
		class="mx-px size-3 shrink-0 rounded-[3px] border-[1.5px] border-ink bg-plain"
		aria-hidden="true"
	></span>
{/if}

<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import TaskMark from './TaskMark.svelte';

	const eventClass = 'h-3.5 w-7 rounded-[4px] border-[1.5px] border-ink';
</script>

<!-- What the signs in the month grid mean. -->
<div
	class="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-line bg-panel-bar px-4 py-2.5 text-xs text-ink-soft"
>
	<p class="mr-auto">Choose a day to add to it.</p>
	<ul class="flex flex-wrap items-center gap-x-4 gap-y-1.5" aria-label="Key">
		<li class="flex items-center gap-1.5">
			<span class={[eventClass, 'border-dashed bg-tan/40']} aria-hidden="true"></span>
			Expected event
		</li>
		<li class="flex items-center gap-1.5">
			<span
				class={[eventClass, 'flex items-center justify-center bg-tan text-ink']}
				aria-hidden="true"
			>
				<CheckIcon class="size-2.5" strokeWidth={4} />
			</span>
			Confirmed
		</li>
		<li class="flex items-center gap-1.5"><TaskMark status="todo" /> Task to do</li>
		<li class="flex items-center gap-1.5"><TaskMark status="todo" overdue /> Overdue</li>
		<li class="flex items-center gap-1.5"><TaskMark status="done" /> Done</li>
		<li class="flex items-center gap-1.5"><TaskMark status="skipped" /> Skipped</li>
	</ul>
</div>

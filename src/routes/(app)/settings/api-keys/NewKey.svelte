<script lang="ts">
	import { onMount } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';

	let { name, value }: { name: string; value: string } = $props();

	const id = $props.id();
	let input = $state<HTMLInputElement | null>(null);
	let status = $state('');
	// Copying needs JavaScript, so the button appears only when it runs.
	let canCopy = $state(false);
	onMount(() => {
		canCopy = true;
	});

	async function copy() {
		try {
			// Missing when the app is served over plain http from another machine.
			await navigator.clipboard.writeText(value);
			status = 'Copied.';
		} catch {
			input?.select();
			status = 'The key is selected. Copy it from your keyboard or menu.';
		}
	}
</script>

<div class="mt-3">
	<p class="mb-2 font-bold wrap-anywhere">“{name}” is ready.</p>
	<label for={id} class="font-display font-bold">API key</label>
	<div class="mt-1 flex flex-wrap items-center gap-3">
		<Input
			{id}
			bind:ref={input}
			{value}
			readonly
			autocomplete="off"
			spellcheck={false}
			class="min-w-0 flex-1 basis-60"
		/>
		{#if canCopy}
			<Button onclick={copy}>Copy key</Button>
		{/if}
	</div>
	<p class="mt-2 text-sm text-pretty">
		Copy it now. It will not be shown again. If it is lost, revoke it and create another.
	</p>
	<p role="status" class="text-sm">{status}</p>
</div>

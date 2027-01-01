<script lang="ts">
	import { onMount } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { INVITE_DAYS } from '#lib/schemas/accounts.ts';

	let { link }: { link: string } = $props();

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
			await navigator.clipboard.writeText(link);
			status = 'Copied.';
		} catch {
			input?.select();
			status = 'The link is selected. Copy it from your keyboard or menu.';
		}
	}
</script>

<div class="mt-3">
	<label for={id} class="font-display font-bold">Invite link</label>
	<div class="mt-1 flex flex-wrap items-center gap-3">
		<Input {id} bind:ref={input} value={link} readonly class="min-w-0 flex-1 basis-60" />
		{#if canCopy}
			<Button onclick={copy}>Copy link</Button>
		{/if}
	</div>
	<p class="mt-2 text-sm text-pretty">
		Send it to the person you are inviting. It works once, for {INVITE_DAYS} days, and is not shown again.
	</p>
	<p role="status" class="text-sm">{status}</p>
</div>

<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';
	import * as Field from '#lib/components/ui/field/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';

	type Props = {
		name: string;
		label: string;
		type: 'text' | 'email' | 'password';
		autocomplete: HTMLInputAttributes['autocomplete'];
		value?: string;
		hint?: string;
		error?: string;
	};

	let { name, label, type, autocomplete, value, hint, error }: Props = $props();

	const id = $props.id();
	const describedBy = $derived(
		[hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
	);
</script>

<Field.Field data-invalid={error ? true : undefined}>
	<Field.Label for={id}>{label}</Field.Label>
	<Input
		{id}
		{name}
		{type}
		{autocomplete}
		{value}
		required
		aria-invalid={error ? true : undefined}
		aria-describedby={describedBy}
	/>
	{#if hint}<Field.Description id="{id}-hint">{hint}</Field.Description>{/if}
	{#if error}<Field.Error id="{id}-error">{error}</Field.Error>{/if}
</Field.Field>

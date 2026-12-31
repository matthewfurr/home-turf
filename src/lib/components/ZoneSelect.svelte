<script lang="ts">
	import * as Field from '#lib/components/ui/field/index.ts';

	let { value = $bindable(''), error }: { value?: string; error?: string } = $props();

	const id = $props.id();
	const zones = Array.from({ length: 13 }, (_, i) => [`${i + 1}a`, `${i + 1}b`]).flat();
</script>

<!-- The browser's own select: it works without JavaScript, and with every keyboard and phone. -->
<Field.Field data-invalid={error ? true : undefined}>
	<Field.Label for={id}>USDA hardiness zone</Field.Label>
	<select
		{id}
		name="hardinessZone"
		bind:value
		required
		aria-invalid={error ? true : undefined}
		aria-describedby={error ? `${id}-error` : undefined}
		class="h-11 rounded-md border-2 border-input bg-white px-2.5 text-base focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none aria-invalid:border-destructive md:h-9 md:text-sm"
	>
		<option value="">Choose a zone</option>
		{#each zones as zone (zone)}
			<option value={zone}>{zone}</option>
		{/each}
	</select>
	{#if error}<Field.Error id="{id}-error">{error}</Field.Error>{/if}
</Field.Field>

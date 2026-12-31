<script lang="ts">
	import * as Field from '#lib/components/ui/field/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { areaKinds } from '#lib/schemas/areas.ts';

	type Props = {
		/** What the fields start out holding. */
		values?: { name?: string; kind?: string; notes?: string };
		/** A message for each field the server refused. */
		errors?: Record<string, string>;
	};

	let { values = {}, errors = {} }: Props = $props();

	const id = $props.id();
	const labels = { lawn: 'Lawn', bed: 'Bed', planting: 'Planting' };
</script>

<Field.Field data-invalid={errors.name ? true : undefined}>
	<Field.Label for="{id}-name">Name</Field.Label>
	<Input
		id="{id}-name"
		name="name"
		value={values.name ?? ''}
		required
		maxlength={80}
		aria-invalid={errors.name ? true : undefined}
		aria-describedby={errors.name ? `${id}-name-error` : undefined}
	/>
	{#if errors.name}<Field.Error id="{id}-name-error">{errors.name}</Field.Error>{/if}
</Field.Field>

<Field.Field data-invalid={errors.kind ? true : undefined}>
	<Field.Label for="{id}-kind">Kind</Field.Label>
	<!-- The browser's own select: it works without JavaScript. -->
	<select
		id="{id}-kind"
		name="kind"
		value={values.kind ?? areaKinds[0]}
		aria-invalid={errors.kind ? true : undefined}
		aria-describedby={errors.kind ? `${id}-kind-error` : undefined}
		class="h-11 rounded-md border-2 border-input bg-white px-2.5 text-base focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none aria-invalid:border-destructive md:h-9 md:text-sm"
	>
		{#each areaKinds as kind (kind)}
			<option value={kind}>{labels[kind]}</option>
		{/each}
	</select>
	{#if errors.kind}<Field.Error id="{id}-kind-error">{errors.kind}</Field.Error>{/if}
</Field.Field>

<Field.Field data-invalid={errors.notes ? true : undefined}>
	<Field.Label for="{id}-notes">Notes (optional)</Field.Label>
	<Textarea
		id="{id}-notes"
		name="notes"
		value={values.notes ?? ''}
		aria-invalid={errors.notes ? true : undefined}
		aria-describedby={errors.notes ? `${id}-notes-error` : undefined}
	/>
	{#if errors.notes}<Field.Error id="{id}-notes-error">{errors.notes}</Field.Error>{/if}
</Field.Field>

<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import YardForm from '#lib/components/YardForm.svelte';
	import { tools } from '#lib/shell/tools.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const id = $props.id();
	const problem = $derived(form && 'agroProblem' in form ? form.agroProblem : undefined);

	const saved = $derived(form && 'agroSaved' in form ? form.agroSaved : undefined);

	// A summary cannot hold a Button, so it takes the button's classes. The linter cannot see the
	// types of what a component's module script exports.
	// eslint-disable-next-line @typescript-eslint/no-unsafe-call
	const buttonClass = buttonVariants({ size: 'sm' }) as string;

	const tool = tools.find(({ id }) => id === 'settings')!;
</script>

<svelte:head><title>{tool.label} · Home Turf</title></svelte:head>

<div class="max-w-sm">
	<h2 class="mb-4 font-display text-lg font-extrabold">Yard</h2>
	<YardForm {form} yard={data.yard} />
	{#if data.agro}
		<section class="mt-6 border-t-2 border-line pt-5">
			<form
				method="POST"
				action="?/agro"
				novalidate
				class="flex flex-col gap-3"
				{@attach enhance()}
			>
				<Field.Field data-invalid={problem ? true : undefined}>
					<Field.Label for="{id}-key">Agromonitoring key</Field.Label>
					<!-- Not a password field, which a password manager would fill with the sign-in one. -->
					<Input
						id="{id}-key"
						name="key"
						autocomplete="off"
						autocapitalize="off"
						spellcheck="false"
						aria-invalid={problem ? true : undefined}
						aria-describedby="{id}-help{data.agro.hasKey ? ` ${id}-set` : ''}{problem
							? ` ${id}-error`
							: ''}"
					/>
					<Field.Description id="{id}-help">
						Optional. With a key, soil temperature comes from Agromonitoring. Without one it comes
						from Open-Meteo.
					</Field.Description>
					{#if data.agro.hasKey}
						<p id="{id}-set" class="text-sm font-semibold">A key is set.</p>
					{/if}
					{#if problem}<Field.Error id="{id}-error">{problem}</Field.Error>{/if}
				</Field.Field>
				<Button type="submit" class="self-start">Save key</Button>
				<!-- Always in the page, as the yard form's is, so that it is announced. -->
				<p role="status" class="text-sm font-semibold empty:absolute">
					{#if saved?.sampled}
						Key saved. Soil temperature now comes from Agromonitoring.
					{:else if saved}
						Key saved. Agromonitoring could not be reached just now, so the first reading will come
						later.
					{/if}
				</p>
			</form>
			{#if data.agro.hasKey}
				<!-- Opening this is the "are you sure", with or without JavaScript. -->
				<details class="mt-4">
					<summary class={[buttonClass, 'list-none [&::-webkit-details-marker]:hidden']}>
						Remove the key
					</summary>
					<form method="POST" action="?/agro" class="mt-3" {@attach enhance()}>
						<p class="mb-3 text-pretty">
							The readings from Agromonitoring go with it, and soil temperature comes from
							Open-Meteo again.
						</p>
						<Button type="submit" name="remove" value="1" variant="destructive" size="sm">
							Yes, remove the key
						</Button>
					</form>
				</details>
			{/if}
		</section>
	{/if}
	<footer class="mt-4 text-xs text-ink-soft">
		<a
			href="https://open-meteo.com/"
			target="_blank"
			rel="noopener noreferrer"
			class="inline-flex min-h-11 items-center rounded-md underline focus-visible:outline-3 focus-visible:outline-ring"
		>
			Weather data by Open-Meteo.com
		</a>
	</footer>
</div>

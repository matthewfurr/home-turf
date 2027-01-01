<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { MAX_KEY_NAME } from '#lib/schemas/apiKeys.ts';
	import NewKey from './NewKey.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const id = $props.id();

	// A summary cannot hold a Button, so it takes the button's classes. The linter cannot see the
	// types of what a component's module script exports.
	// eslint-disable-next-line @typescript-eslint/no-unsafe-call
	const buttonClass = buttonVariants({ size: 'sm' }) as string;
	const summaryClass = [buttonClass, 'list-none [&::-webkit-details-marker]:hidden'];

	const date = $derived(
		new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: data.timeZone })
	);
</script>

<svelte:head><title>API keys · Home Turf</title></svelte:head>

<div class="flex max-w-2xl flex-col gap-8">
	<section aria-labelledby="keys-heading">
		<h2 id="keys-heading" class="font-display text-lg font-extrabold">API keys</h2>
		<p class="mt-1 text-pretty">
			A key lets Home Assistant or a script read and change the yard. It cannot manage accounts or
			keys. The
			<!-- Padding on a link in a sentence makes it taller to tap without moving the lines. -->
			<a class="underline max-md:py-[13px]" href={resolve('/api/v1/openapi.json')}>
				API description
			</a>
			says how to use one.
		</p>
		{#if data.keys.length === 0}
			<p class="mt-2">No keys yet.</p>
		{:else}
			<ul class="mt-2 divide-y-2 divide-line border-y-2 border-line">
				{#each data.keys as key (key.id)}
					<li class="flex flex-wrap items-center justify-between gap-3 py-3">
						<div class="min-w-0">
							<p class="font-bold wrap-anywhere">{key.name}</p>
							<p class="text-sm text-ink-soft">
								Created {date.format(key.createdAt)} ·
								{key.lastUsedAt ? `Last used ${date.format(key.lastUsedAt)}` : 'Never used'}
							</p>
						</div>
						<!-- Opening this is the "are you sure", with or without JavaScript. -->
						<details class="open:w-full">
							<summary class={summaryClass}>
								Revoke <span class="sr-only">{key.name}</span>
							</summary>
							<form method="POST" action="?/revoke" class="mt-3" {@attach enhance()}>
								<input type="hidden" name="id" value={key.id} />
								<p class="mb-3 text-pretty">
									Whatever uses {key.name} will stop working at once.
								</p>
								<Button type="submit" variant="destructive" size="sm">
									Yes, revoke {key.name}
								</Button>
							</form>
						</details>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section aria-labelledby="create-heading">
		<h2 id="create-heading" class="mb-3 font-display text-lg font-extrabold">Create a key</h2>
		<form
			method="POST"
			action="?/create"
			novalidate
			class="flex max-w-sm flex-col gap-3"
			{@attach enhance()}
		>
			<Field.Field data-invalid={form?.problem ? true : undefined}>
				<Field.Label for="{id}-name">Name</Field.Label>
				<Input
					id="{id}-name"
					name="name"
					value={form?.name ?? ''}
					required
					maxlength={MAX_KEY_NAME}
					autocomplete="off"
					aria-invalid={form?.problem ? true : undefined}
					aria-describedby={form?.problem ? `${id}-name-error` : undefined}
				/>
				{#if form?.problem}
					<Field.Error id="{id}-name-error">{form.problem}</Field.Error>
				{/if}
			</Field.Field>
			<Button type="submit" variant="primary" class="self-start">Create key</Button>
		</form>
		{#if form?.created}
			{#key form.created.key}<NewKey name={form.created.name} value={form.created.key} />{/key}
		{/if}
	</section>
</div>

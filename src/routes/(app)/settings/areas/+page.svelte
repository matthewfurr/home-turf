<script lang="ts">
	import { enhance } from '$app/forms';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
	import AreaFields from './AreaFields.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// A summary cannot hold a Button, so it takes the button's classes. The linter cannot see the
	// types of what a component's module script exports.
	// eslint-disable-next-line @typescript-eslint/no-unsafe-call
	const buttonClass = buttonVariants({ size: 'sm' }) as string;
	const summaryClass = [buttonClass, 'list-none [&::-webkit-details-marker]:hidden'];

	const kinds = { lawn: 'Lawn', bed: 'Bed', planting: 'Planting' };

	// The add form has no area yet, so its refusals carry an empty id.
	const addFailed = $derived(form?.id === '' ? form : null);
</script>

<svelte:head><title>Areas · Home Turf</title></svelte:head>

<div class="flex max-w-2xl flex-col gap-8">
	<section aria-labelledby="areas-heading">
		<h2 id="areas-heading" class="font-display text-lg font-extrabold">Areas</h2>
		{#if data.areas.length === 0}
			<p class="mt-1">No areas yet. Add the parts of your yard you look after.</p>
		{:else}
			<ul class="mt-2 divide-y-2 divide-line border-y-2 border-line">
				{#each data.areas as area (area.id)}
					{const failed = $derived(form?.id === area.id ? form : null)}
					<li class="py-3">
						<p class="flex flex-wrap items-center gap-2 font-bold wrap-anywhere">
							{area.name}
							<Badge variant="secondary">{kinds[area.kind]}</Badge>
						</p>
						{#if area.notes}
							<p class="text-sm wrap-anywhere whitespace-pre-line text-ink-soft">{area.notes}</p>
						{/if}
						<div class="mt-2 flex flex-wrap items-start gap-3">
							<details class="open:w-full" open={Boolean(failed)}>
								<summary class={summaryClass}>
									Edit <span class="sr-only">{area.name}</span>
								</summary>
								<form
									method="POST"
									action="?/update"
									novalidate
									class="mt-3 flex max-w-sm flex-col gap-3"
									{@attach enhance(({ formElement }) => async ({ result, update }) => {
										// A reset would empty the fields: they were filled in by script.
										await update({ reset: false });
										if (result.type === 'success') {
											formElement.closest('details')?.removeAttribute('open');
										}
									})}
								>
									<input type="hidden" name="id" value={area.id} />
									<AreaFields values={failed?.values ?? area} errors={failed?.fields} />
									<Button type="submit" size="sm" class="self-start">
										Save <span class="sr-only">{area.name}</span>
									</Button>
								</form>
							</details>
							<!-- Opening this is the "are you sure", with or without JavaScript. -->
							<details class="open:w-full">
								<summary class={summaryClass}>
									Archive <span class="sr-only">{area.name}</span>
								</summary>
								<form method="POST" action="?/archive" class="mt-3" {@attach enhance()}>
									<input type="hidden" name="id" value={area.id} />
									<p class="mb-3 text-pretty">
										{area.name} will be taken out of this list. What is already recorded for it is kept.
									</p>
									<Button type="submit" variant="destructive" size="sm">
										Yes, archive {area.name}
									</Button>
								</form>
							</details>
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section aria-labelledby="add-heading">
		<h2 id="add-heading" class="mb-3 font-display text-lg font-extrabold">Add an area</h2>
		<form
			method="POST"
			action="?/create"
			novalidate
			class="flex max-w-sm flex-col gap-3"
			{@attach enhance()}
		>
			<AreaFields values={addFailed?.values} errors={addFailed?.fields} />
			<Button type="submit" variant="primary" class="self-start">Add area</Button>
		</form>
	</section>
</div>

<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Field from '#lib/components/ui/field/index.ts';
	import AccountField from '../../AccountField.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Join · Home Turf</title></svelte:head>

{#if !data.open || form?.closed}
	<h1 class="font-display text-2xl leading-tight font-extrabold">
		This invite link is no longer valid
	</h1>
	<p class="mt-1 mb-6 text-pretty">Ask the owner of this install for a new one.</p>
	<Button href={resolve('/(auth)/login')}>Go to sign in</Button>
{:else}
	<h1 class="font-display text-2xl leading-tight font-extrabold">Join the household</h1>
	<p class="mt-1 mb-6 text-pretty">Choose the email and password you will sign in with.</p>

	<form method="POST" novalidate {@attach enhance()}>
		<Field.Group class="gap-5">
			<AccountField
				name="name"
				label="Name"
				type="text"
				autocomplete="name"
				value={form?.values.name}
				error={form?.fields.name}
			/>
			<AccountField
				name="email"
				label="Email"
				type="email"
				autocomplete="username"
				value={form?.values.email}
				error={form?.fields.email}
			/>
			<AccountField
				name="password"
				label="Password"
				type="password"
				autocomplete="new-password"
				hint="At least 8 characters."
				error={form?.fields.password}
			/>
			<Button type="submit" variant="primary">Create account</Button>
		</Field.Group>
	</form>
{/if}

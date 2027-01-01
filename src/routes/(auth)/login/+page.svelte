<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Field from '#lib/components/ui/field/index.ts';
	import AccountField from '../AccountField.svelte';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
</script>

<svelte:head><title>Sign in · Home Turf</title></svelte:head>

<h1 class="mb-6 font-display text-2xl leading-tight font-extrabold">Sign in</h1>

<form method="POST" novalidate {@attach enhance()}>
	<Field.Group class="gap-5">
		{#if form?.fields.form}<Field.Error>{form.fields.form}</Field.Error>{/if}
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
			autocomplete="current-password"
			error={form?.fields.password}
		/>
		<Button type="submit" variant="primary">Sign in</Button>
	</Field.Group>
</form>

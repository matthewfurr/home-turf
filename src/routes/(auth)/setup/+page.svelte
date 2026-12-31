<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Field from '#lib/components/ui/field/index.ts';
	import AccountField from '../AccountField.svelte';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
</script>

<svelte:head><title>Set up · Home Turf</title></svelte:head>

<h1 class="font-display text-2xl leading-tight font-extrabold">Create your account</h1>
<p class="mt-1 mb-6 text-pretty">
	You will be the owner of this install. Nobody else can sign up on their own.
</p>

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

<script lang="ts">
	import { enhance } from '$app/forms';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
	import InviteLink from './InviteLink.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// A summary cannot hold a Button, so it takes the button's classes. The linter cannot see the
	// types of what a component's module script exports.
	// eslint-disable-next-line @typescript-eslint/no-unsafe-call
	const buttonClass = buttonVariants({ size: 'sm' }) as string;
	const summaryClass = [buttonClass, 'list-none [&::-webkit-details-marker]:hidden'];

	// UTC until there is a yard profile to take the time zone from.
	const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
</script>

<svelte:head><title>Accounts · Home Turf</title></svelte:head>

<div class="flex max-w-2xl flex-col gap-8">
	<section aria-labelledby="members-heading">
		<h2 id="members-heading" class="font-display text-lg font-extrabold">Members</h2>
		{#if form?.message}<p role="alert" class="mt-1 text-destructive">{form.message}</p>{/if}
		<ul class="mt-2 divide-y-2 divide-line border-y-2 border-line">
			{#each data.members as member (member.id)}
				<li class="flex flex-wrap items-center justify-between gap-3 py-3">
					<div class="min-w-0">
						<p class="flex flex-wrap items-center gap-2 font-bold wrap-anywhere">
							{member.name}
							<Badge variant="secondary">{member.role === 'owner' ? 'Owner' : 'Member'}</Badge>
						</p>
						<p class="text-sm wrap-anywhere text-ink-soft">{member.email}</p>
					</div>
					{#if member.role === 'member'}
						<!-- Opening this is the "are you sure", with or without JavaScript. -->
						<details class="open:w-full">
							<summary class={summaryClass}>
								Remove <span class="sr-only">{member.name}</span>
							</summary>
							<form method="POST" action="?/remove" class="mt-3" {@attach enhance()}>
								<input type="hidden" name="id" value={member.id} />
								<p class="mb-3 text-pretty">
									{member.name} will be signed out and will not be able to sign in again.
								</p>
								<Button type="submit" variant="destructive" size="sm">
									Yes, remove {member.name}
								</Button>
							</form>
						</details>
					{/if}
				</li>
			{/each}
		</ul>
	</section>

	<section aria-labelledby="invite-heading">
		<h2 id="invite-heading" class="font-display text-lg font-extrabold">Invite someone</h2>
		<p class="mt-1 mb-3 text-pretty">
			Members can do everything except manage accounts and settings for the install.
		</p>
		<form method="POST" action="?/invite" {@attach enhance()}>
			<Button type="submit" variant="primary">Create invite link</Button>
		</form>
		{#if form?.link}
			{#key form.link}<InviteLink link={form.link} />{/key}
		{/if}
	</section>

	<section aria-labelledby="open-heading">
		<h2 id="open-heading" class="font-display text-lg font-extrabold">Open invites</h2>
		{#if data.openInvites.length === 0}
			<p class="mt-1">No invites are waiting to be used.</p>
		{:else}
			<ul class="mt-2 divide-y-2 divide-line border-y-2 border-line">
				{#each data.openInvites as invite (invite.id)}
					<li class="flex flex-wrap items-center justify-between gap-3 py-3">
						<p>Expires {date.format(invite.expiresAt)}</p>
						<form method="POST" action="?/revoke" {@attach enhance()}>
							<input type="hidden" name="id" value={invite.id} />
							<Button type="submit" variant="destructive" size="sm">
								Revoke <span class="sr-only">
									invite that expires {date.format(invite.expiresAt)}
								</span>
							</Button>
						</form>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
</div>

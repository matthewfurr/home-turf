import type { LayoutServerLoad } from './$types';

/** The settings pages that exist and that this user may open, in menu order. */
export const load: LayoutServerLoad = ({ locals }) => {
	const isOwner = locals.actor?.type === 'user' && locals.actor.role === 'owner';
	const yard = { label: 'Yard', route: '/(app)/settings/yard' as const };
	const areas = { label: 'Areas', route: '/(app)/settings/areas' as const };
	const accounts = { label: 'Accounts', route: '/(app)/settings/accounts' as const };
	const apiKeys = { label: 'API keys', route: '/(app)/settings/api-keys' as const };
	return { settingsPages: isOwner ? [yard, areas, accounts, apiKeys] : [yard, areas] };
};

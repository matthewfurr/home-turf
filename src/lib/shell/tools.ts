export type ToolDef = {
	id: 'week' | 'calendar' | 'settings';
	label: string;
	href: string;
	art: string;
};

/** The tools that exist, in launcher order. */
export const tools: readonly ToolDef[] = [
	{ id: 'week', label: 'This week', href: '/week', art: '/art/tool-week.svg' },
	{ id: 'calendar', label: 'Calendar', href: '/calendar', art: '/art/tool-calendar.svg' },
	{ id: 'settings', label: 'Settings', href: '/settings', art: '/art/tool-settings.svg' }
];

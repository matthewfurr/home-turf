/** The browser's own select, which works without JavaScript, made to look like our inputs. */
export const selectClass =
	'h-11 w-full min-w-0 rounded-md border-2 border-input bg-white px-2.5 text-base focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none aria-invalid:border-destructive md:h-9 md:text-sm';

/** The label around a radio button, one of a few side by side in a tan tray. */
export const choiceClass =
	'flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-md border-2 border-transparent px-2 whitespace-nowrap font-display font-bold has-checked:border-ink has-checked:bg-plain has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring md:min-h-9';

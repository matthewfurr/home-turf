<script lang="ts" module>
	import { type VariantProps, tv } from 'tailwind-variants';
	import { cn, type WithElementRef } from '#lib/utils.js';
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';

	/**
	 * A face standing on a solid lower edge: it lifts a little on hover and presses down on click.
	 * Yellow (`primary`) is the main action on a screen, green (`done`) completes something,
	 * red (`destructive`) deletes or revokes, white (`default`) is everything else.
	 */
	export const buttonVariants = tv({
		base: [
			'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border-2 border-(--edge) bg-(--face) font-display font-bold whitespace-nowrap text-ink select-none',
			'shadow-[0_4px_0_var(--edge)] transition-[translate,box-shadow] duration-75 ease-out motion-reduce:transition-none',
			'hover:-translate-y-px hover:shadow-[0_5px_0_var(--edge)]',
			'active:translate-y-[3px] active:shadow-[0_1px_0_var(--edge)]',
			'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring',
			'disabled:pointer-events-none disabled:opacity-55 aria-disabled:pointer-events-none aria-disabled:opacity-55',
			"max-md:min-h-11 max-md:min-w-11 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
		],
		variants: {
			variant: {
				default: '[--edge:var(--color-plain-edge)] [--face:var(--color-plain)]',
				primary: '[--edge:var(--color-primary-edge)] [--face:var(--color-primary)]',
				done: '[--edge:var(--color-done-edge)] [--face:var(--color-done)]',
				destructive: 'text-white [--edge:var(--color-danger-edge)] [--face:var(--color-danger)]'
			},
			size: {
				default: 'h-10 px-4 text-base',
				sm: 'h-8 px-3 text-sm'
			}
		},
		defaultVariants: {
			variant: 'default',
			size: 'default'
		}
	});

	export type ButtonVariant = VariantProps<typeof buttonVariants>['variant'];
	export type ButtonSize = VariantProps<typeof buttonVariants>['size'];

	export type ButtonProps = WithElementRef<HTMLButtonAttributes> &
		WithElementRef<HTMLAnchorAttributes> & {
			variant?: ButtonVariant;
			size?: ButtonSize;
		};
</script>

<script lang="ts">
	let {
		class: className,
		variant = 'default',
		size = 'default',
		ref = $bindable(null),
		href = undefined,
		type = 'button',
		disabled,
		children,
		...restProps
	}: ButtonProps = $props();
</script>

{#if href}
	<a
		bind:this={ref}
		data-slot="button"
		class={cn(buttonVariants({ variant, size }), className)}
		href={disabled ? undefined : href}
		aria-disabled={disabled}
		role={disabled ? 'link' : undefined}
		tabindex={disabled ? -1 : undefined}
		{...restProps}
	>
		{@render children?.()}
	</a>
{:else}
	<button
		bind:this={ref}
		data-slot="button"
		class={cn(buttonVariants({ variant, size }), className)}
		{type}
		{disabled}
		{...restProps}
	>
		{@render children?.()}
	</button>
{/if}

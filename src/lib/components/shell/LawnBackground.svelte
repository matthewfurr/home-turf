<script lang="ts">
	import type { LawnPattern } from '#lib/shell/lawn-pattern.ts';

	let { pattern }: { pattern: LawnPattern } = $props();
</script>

<!-- Two passes of the same mower: grass leaning away (light), then the pattern cut leaning back (dark). -->
<div class="lawn" aria-hidden="true">
	<div class="cut {pattern}"></div>
</div>

<style>
	.lawn,
	.cut {
		position: fixed;
		inset: 0;
		background-size: 512px 512px;
	}

	.lawn {
		z-index: -1;
		background-color: var(--color-lawn-light);
		background-image: url('/lawn/grass-light.webp');
	}

	.cut {
		background-color: var(--color-lawn-dark);
		background-image: url('/lawn/grass-dark.webp');
	}

	.stripes {
		mask-image: repeating-linear-gradient(90deg, #000 0 93px, transparent 98px 191px, #000 196px);
	}

	.diagonal {
		mask-image: repeating-linear-gradient(-52deg, #000 0 83px, transparent 88px 171px, #000 176px);
	}

	/* The shapes run past the tile so the softened edge joins up with the next one. */
	.checkerboard {
		mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='224' height='224'%3E%3Cfilter id='b' x='-1' y='-1' width='3' height='3'%3E%3CfeGaussianBlur stdDeviation='1.3'/%3E%3C/filter%3E%3Cpath filter='url(%23b)' d='M-112-112H0V0h112v112H0v112h-112V112H0V0h-112zM112 112h112V0h112v112H224v112h112v112H224V224H112v112H0V224h112zM112 0V-112h112V0z'/%3E%3C/svg%3E");
	}

	.diamonds {
		mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='168' height='264'%3E%3Cfilter id='b' x='-1' y='-1' width='3' height='3'%3E%3CfeGaussianBlur stdDeviation='1.3'/%3E%3C/filter%3E%3Cpath filter='url(%23b)' d='M84 0l84 132-84 132L0 132zM84-264l84 132L84 0 0-132zM84 264l84 132-84 132L0 396zM-84 0L0 132-84 264-168 132zM252 0l84 132-84 132-84-132z'/%3E%3C/svg%3E");
	}
</style>

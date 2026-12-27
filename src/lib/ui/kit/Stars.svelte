<script lang="ts" module>
	/** The rating at a point across the stars: the left half of a star is a half. */
	export function ratingAt(clientX: number, stars: Element): number {
		const { left, width } = stars.getBoundingClientRect();
		return Math.min(5, Math.max(0.5, Math.ceil(((clientX - left) / width) * 10) / 2));
	}
</script>

<script lang="ts">
	/** Five pen-drawn stars, coloured in up to `value`, which goes by halves. */
	let { value, size = 30, cell = size }: { value: number; size?: number; cell?: number } = $props();

	const STAR =
		'M12 3.4c.9 1.9 1.7 3.7 2.6 5.5 2 .3 4 .5 6 .9-1.5 1.4-2.9 2.8-4.4 4.2.3 2 .7 4 1 6-1.8-.9-3.5-1.9-5.3-2.8-1.7 1-3.5 1.9-5.2 2.8.3-2 .7-4 1-6-1.5-1.4-2.9-2.8-4.3-4.2 2-.3 4-.6 6-.8.8-1.9 1.7-3.7 2.6-5.6Z';
</script>

<span class="stars" aria-hidden="true">
	{#each [1, 2, 3, 4, 5] as n (n)}
		<svg viewBox="0 0 24 24" width={size} height={size} style:margin="0 {(cell - size) / 2}px">
			{#if value >= n - 0.5}<path class="fill" class:half={value < n} d={STAR} />{/if}
			<path class="line" class:on={value >= n - 0.5} d={STAR} />
		</svg>
	{/each}
</span>

<style>
	.stars {
		display: flex;
		align-items: center;
	}
	svg {
		flex: none;
	}
	.fill {
		fill: #e3ac3f;
	}
	.half {
		clip-path: inset(0 50% 0 0);
	}
	.line {
		fill: none;
		stroke: var(--pencil);
		stroke-width: 1.5;
		stroke-linejoin: round;
	}
	.line.on {
		stroke: var(--ink);
	}
</style>

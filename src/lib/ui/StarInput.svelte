<script lang="ts">
	import { ratingText, t } from '../i18n/index.svelte.ts';
	import Stars, { starAt } from './kit/Stars.svelte';

	/**
	 * Choose a rating with the stars: tap one for a full star, again for a half, and again for none. Sliding
	 * goes by whole stars, and the arrow keys by halves. 0 is no rating yet.
	 */
	let { value = $bindable(0), label }: { value?: number; label: string } = $props();
	let box: HTMLDivElement;

	/** Where the finger went down, until it moves far enough to be sliding. */
	let tapX: number | null = null;

	function down(e: PointerEvent) {
		box.setPointerCapture(e.pointerId);
		tapX = e.clientX;
	}
	function move(e: PointerEvent) {
		if (!box.hasPointerCapture(e.pointerId)) return;
		if (tapX !== null && Math.abs(e.clientX - tapX) < 10) return;
		tapX = null;
		value = starAt(e.clientX, box);
	}
	function up() {
		if (tapX === null) return;
		const star = starAt(tapX, box);
		tapX = null;
		if (value === star) value = star - 0.5;
		else if (value === star - 0.5) value = 0;
		else value = star;
	}
</script>

<!-- The slider is there for the keyboard and screen readers. Fingers use the stars around it, because
     iPhones only move a slider when its handle is dragged. -->
<div
	class="input"
	role="presentation"
	data-testid="rating-stars"
	bind:this={box}
	onpointerdown={down}
	onpointermove={move}
	onpointerup={up}
	onpointercancel={() => (tapX = null)}
>
	<Stars {value} size={28} cell={44} />
	<input
		type="range"
		min="0"
		max="5"
		step="0.5"
		aria-label={label}
		aria-valuetext={value ? ratingText(value) : t('review.no_rating')}
		data-testid="rating"
		bind:value
	/>
</div>

<style>
	.input {
		position: relative;
		width: 220px;
		height: 44px;
		display: flex;
		cursor: pointer;
		/* Sliding sideways rates; up and down still scrolls. */
		touch-action: pan-y;
	}
	input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		margin: 0;
		opacity: 0;
		pointer-events: none;
	}
	.input:has(input:focus-visible) {
		outline: 2px dashed var(--ink);
		outline-offset: 2px;
		border-radius: 10px;
	}
</style>

<script lang="ts">
	import { ratingText, t } from '../i18n/index.svelte.ts';
	import Stars, { ratingAt } from './kit/Stars.svelte';

	/** Choose a rating by tapping or sliding over the stars, or with the arrow keys. 0 is no rating yet. */
	let { value = $bindable(0), label }: { value?: number; label: string } = $props();
	let box: HTMLDivElement;

	function set(e: PointerEvent) {
		if (e.type === 'pointerdown') box.setPointerCapture(e.pointerId);
		else if (!box.hasPointerCapture(e.pointerId)) return;
		value = ratingAt(e.clientX, box);
	}
</script>

<!-- The slider is there for the keyboard and screen readers. Fingers use the stars around it, because
     iPhones only move a slider when its handle is dragged. -->
<div
	class="input"
	role="presentation"
	data-testid="rating-stars"
	bind:this={box}
	onpointerdown={set}
	onpointermove={set}
>
	<Stars {value} size={34} cell={44} />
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

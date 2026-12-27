<script lang="ts">
	import { onMount } from 'svelte';
	import FruitArt from '../art/FruitArt.svelte';
	import { readHidden, writeHidden } from '../filters.ts';
	import { speciesName, t } from '../i18n/index.svelte.ts';
	import { EDIBLE } from '../site.ts';
	import { app } from '../state.svelte.ts';

	/** Settings: which fruits the map shows. Remembered on this device. */
	const fruits = $derived([...EDIBLE].sort((a, b) => speciesName(a).localeCompare(speciesName(b), 'pt')));

	// Fruit pages have this menu too, without the map that reads it at the start.
	onMount(() => (app.hidden = readHidden(localStorage)));

	function toggle(id: string) {
		const hide = !app.hidden.includes(id);
		app.hidden = hide ? [...app.hidden, id] : app.hidden.filter((h) => h !== id);
		if (hide) app.filters = { ...app.filters, species: app.filters.species.filter((s) => s !== id) };
		writeHidden(app.hidden, localStorage);
	}
</script>

<section aria-labelledby="fruits-title">
	<h3 id="fruits-title">{t('settings.fruits')}</h3>
	<p id="fruits-hint">{t('settings.fruits_hint')}</p>
	<ul aria-describedby="fruits-hint">
		{#each fruits as sp (sp.id)}
			{@const on = !app.hidden.includes(sp.id)}
			<li>
				<label class:off={!on} data-testid="show-{sp.id}">
					<input type="checkbox" checked={on} onchange={() => toggle(sp.id)} />
					<FruitArt species={sp} size={26} />
					<span>{speciesName(sp)}</span>
				</label>
			</li>
		{/each}
	</ul>
</section>

<style>
	section {
		margin-top: 20px;
		padding: 0 20px;
	}
	h3 {
		margin: 0 0 2px;
		font-family: var(--font-hand);
		font-weight: 400;
		font-size: 1.15rem;
		color: var(--pencil);
	}
	p {
		margin: 0 0 6px;
		font-size: 0.95rem;
	}
	ul {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
		gap: 0 12px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	label {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 44px;
		font-family: var(--font-hand);
		font-size: 1.05rem;
		line-height: 1.15;
		cursor: pointer;
	}
	input {
		flex: none;
		width: 18px;
		height: 18px;
		margin: 0;
		accent-color: #5b7a3a;
		cursor: pointer;
	}
	.off span {
		color: var(--pencil);
	}
	.off :global(.art) {
		opacity: 0.4;
	}
</style>

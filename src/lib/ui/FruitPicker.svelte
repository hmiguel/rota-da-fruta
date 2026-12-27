<script lang="ts">
	import FruitArt from '../art/FruitArt.svelte';
	import { searchFruits } from '../filters.ts';
	import { i18n, speciesName, t } from '../i18n/index.svelte.ts';

	/** A searchable list of the map's fruits. An empty `value` means the person doesn't know. */
	let { value = $bindable(''), except }: { value?: string; except: string } = $props();

	const uid = $props.id();
	const now = new Date();
	let query = $state('');

	const byName = $derived(
		searchFruits('', now)
			.filter((s) => s.id !== except)
			.sort((a, b) => speciesName(a).localeCompare(speciesName(b), i18n.lang))
	);
	const found = $derived(new Set(searchFruits(query, now).map((s) => s.id)));
	const none = $derived(!byName.some((s) => found.has(s.id)));
	// The chosen fruit stays in view whatever is searched, so it's always clear what will be sent.
	const shown = $derived(byName.filter((s) => found.has(s.id) || s.id === value));
</script>

<fieldset>
	<legend>{t('report.which_fruit')}</legend>
	<input
		class="search"
		type="search"
		autocomplete="off"
		aria-label={t('report.find_fruit')}
		placeholder={t('report.find_fruit')}
		data-testid="fruit-search"
		bind:value={query}
		onkeydown={(e) => e.key === 'Enter' && e.preventDefault()}
	/>
	<div class="list" data-testid="fruit-list">
		<label class="choice" class:on={value === ''}>
			<input type="radio" name="{uid}-fruit" value="" data-testid="fruit-unknown" bind:group={value} />
			{t('report.unknown_fruit')}
		</label>
		{#each shown as s (s.id)}
			<label class="choice" class:on={value === s.id}>
				<input type="radio" name="{uid}-fruit" value={s.id} data-testid="fruit-{s.id}" bind:group={value} />
				<FruitArt species={s} size={32} />
				{speciesName(s)}
			</label>
		{/each}
		<p role="status">{none ? t('report.no_fruit') : ''}</p>
	</div>
</fieldset>

<style>
	fieldset {
		min-width: 0;
		margin: 0 0 14px;
		padding: 0;
		border: 0;
	}
	legend {
		padding: 0;
		margin-bottom: 6px;
	}
	.search {
		box-sizing: border-box;
		width: 100%;
		height: 44px;
		padding: 0 12px;
		border: 1.5px solid var(--pencil);
		border-radius: 10px 12px 0 0;
		background: var(--paper);
		color: var(--ink);
		font-family: var(--font-hand);
		font-size: 1.1rem;
	}
	.search::placeholder {
		color: var(--pencil);
		opacity: 1;
	}
	.list {
		/* Four and a half rows: the cut one shows there is more. */
		max-height: 208px;
		overflow-y: auto;
		overscroll-behavior: contain;
		border: 1.5px solid var(--pencil);
		border-top: 0;
		border-radius: 0 0 10px 13px;
	}
	.choice {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 46px;
		padding: 0 12px;
		font-family: var(--font-hand);
		font-size: 1.1rem;
	}
	.choice.on {
		background: var(--wash);
	}
	.choice input {
		flex: none;
		margin: 0;
		accent-color: var(--ink);
	}
	p {
		margin: 0;
	}
	p:not(:empty) {
		padding: 10px 12px;
	}
</style>

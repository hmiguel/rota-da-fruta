<script lang="ts">
	import { i18n, ratingText, t } from '../i18n/index.svelte.ts';
	import type { Review } from '../submissions.ts';

	import Stars from './kit/Stars.svelte';

	/** What people wrote about one tree, once approved. Nothing shows when there is none. */
	let { reviews }: { reviews: Review[] } = $props();

	const month = (at: string) =>
		new Date(at).toLocaleDateString(i18n.lang === 'en' ? 'en-GB' : 'pt-PT', {
			month: 'long',
			year: 'numeric',
			timeZone: 'Europe/Lisbon'
		});
</script>

{#if reviews.length}
	<section data-testid="reviews" aria-labelledby="reviews-title">
		<h3 id="reviews-title">{t('review.title')}</h3>
		<ul>
			{#each reviews as r (r.id)}
				<li>
					<p class="head">
						<span role="img" aria-label={ratingText(r.rating)}><Stars value={r.rating} size={18} /></span>{month(r.at)}
					</p>
					<p class="note">{r.note}</p>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<style>
	h3 {
		margin: 22px 0 4px;
		font-family: var(--font-hand);
		font-weight: 400;
		font-size: 1.1rem;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		padding: 10px 0;
		border-top: 1px solid var(--rule);
	}
	p {
		margin: 0;
	}
	.head {
		font-size: 0.95rem;
		color: var(--pencil);
	}
	.head {
		display: flex;
		align-items: center;
	}
	.head {
		gap: 8px;
	}
	.note {
		margin-top: 2px;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}
</style>

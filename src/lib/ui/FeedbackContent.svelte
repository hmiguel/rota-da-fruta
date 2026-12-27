<script lang="ts">
	import { i18n, t } from '../i18n/index.svelte.ts';
	import { CONTACT_EMAIL } from '../site.ts';
	import { sendItem, type FeedbackType } from '../submissions.ts';
	import SendForm from './SendForm.svelte';

	let { mail, sending = $bindable(false) }: { mail: string; sending?: boolean } = $props();

	const TYPES: FeedbackType[] = ['idea', 'problem', 'other'];
	const parts = $derived(t('feedback.email').split('{email}'));
</script>

<div class="feedback">
	<SendForm
		choices={{
			legend: t('feedback.kind'),
			options: TYPES.map((value) => ({ value, label: t(`feedback.${value}`), testid: `feedback-${value}` }))
		}}
		noteLabel={t('feedback.note')}
		noteRequired
		thanks={t('send.thanks')}
		bind:sending
		send={({ note, choice, token }) => sendItem({ type: choice as FeedbackType, note }, token, i18n.lang)}
	/>
	<p>{parts[0]}<a href={mail} data-testid="feedback-email">{CONTACT_EMAIL}</a>{parts[1]}</p>
</div>

<style>
	.feedback {
		padding: 4px 20px 8px;
	}
	p {
		margin: 18px 0 0;
	}
	a {
		color: inherit;
	}
</style>

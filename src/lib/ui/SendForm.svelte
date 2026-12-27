<script lang="ts">
	import { onMount, tick, type Snippet } from 'svelte';
	import { i18n, t } from '../i18n/index.svelte.ts';
	import { CONTACT_EMAIL } from '../site.ts';
	import type { SendResult } from '../submissions.ts';
	import { checkPerson, type PersonCheck } from '../turnstile.ts';
	import StarInput from './StarInput.svelte';

	/** The one form for sending things: a note, an optional choice, and what happened. */
	let {
		title = null,
		noteLabel,
		noteRequired = false,
		choices = null,
		rating = null,
		thanks,
		send,
		onBack = null,
		children = null,
		sending = $bindable(false)
	}: {
		/** Shown and focused on opening; leave it out where the panel already has a title. */
		title?: string | null;
		noteLabel: string;
		noteRequired?: boolean;
		/** One must be picked. */
		choices?: { legend: string; options: { value: string; label: string; testid?: string }[] } | null;
		/** Asks for a star rating, with its label as the title, starting from `start` (0 is none); it's then needed to send. */
		rating?: { label: string; start: number } | null;
		thanks: string;
		send: (answers: { note: string; choice: string | null; stars: number; token: string }) => Promise<SendResult>;
		onBack?: (() => void) | null;
		/** More questions, shown before the note. */
		children?: Snippet | null;
		/** Waiting for the answer: whoever shows the form should stay until it's known. */
		sending?: boolean;
	} = $props();

	const uid = $props.id();
	let note = $state('');
	let choice = $state<string | null>(null);
	// svelte-ignore state_referenced_locally
	let stars = $state(rating?.start ?? 0);
	let sent = $state(false);
	let problem = $state<string | null>(null);
	let heading = $state<HTMLElement>();
	let result = $state<HTMLElement>();
	let form = $state<HTMLFormElement>();

	let checkBox = $state<HTMLDivElement>();
	let check: PersonCheck;

	onMount(() => {
		heading?.focus();
		check = checkPerson(checkBox!, i18n.lang);
		return () => check.remove();
	});

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (sending) return;
		problem = null;
		if ((choices && !choice) || (rating && !stars)) {
			problem = 'send.missing_choice';
			form?.querySelector<HTMLElement>('input')?.focus();
			return;
		}
		if (noteRequired && !note.trim()) {
			problem = 'send.missing_note';
			form?.querySelector<HTMLElement>('textarea')?.focus();
			return;
		}
		sending = true;
		const person = await check.token();
		const outcome = person.token ? await send({ note, choice, stars, token: person.token }) : person.problem;
		sending = false;
		if (outcome !== 'sent') {
			if (person.token) check.renew(); // each token works once
			return void (problem = `send.${outcome}`);
		}
		check.remove();
		sent = true;
		await tick();
		result?.focus();
	}

	/** The text around the email address, so the address can be a link. */
	const parts = $derived(problem ? t(problem).split('{email}') : []);
</script>

{#snippet back()}
	{#if onBack}
		<button class="back" type="button" data-testid="send-back" onclick={onBack}>{t('send.back')}</button>
	{/if}
{/snippet}

{#if sent}
	<p class="thanks" tabindex="-1" role="status" data-testid="send-result" bind:this={result}>{thanks}</p>
	{@render back()}
{:else}
	<form novalidate onsubmit={submit} data-testid="send-form" bind:this={form}>
		{#if title}<h3 tabindex="-1" bind:this={heading}>{title}</h3>{/if}
		{#if rating}
			<div class="rating">
				<h3 tabindex="-1" bind:this={heading}>{rating.label}</h3>
				<StarInput label={rating.label} bind:value={stars} />
			</div>
			<!-- For fingers and mice: the keyboard goes by halves. -->
			<p class="hint" aria-hidden="true">{t('review.hint')}</p>
		{/if}
		{#if choices}
			<fieldset>
				<legend>{choices.legend}</legend>
				<div class="choices">
					{#each choices.options as o (o.value)}
						<label class="choice" class:on={choice === o.value}>
							<input type="radio" name="{uid}-choice" value={o.value} data-testid={o.testid} bind:group={choice} />
							{o.label}
						</label>
					{/each}
				</div>
			</fieldset>
		{/if}
		{@render children?.()}
		<label class="note" for="{uid}-note">{noteLabel}</label>
		<textarea
			id="{uid}-note"
			rows="3"
			maxlength="500"
			aria-describedby="{uid}-privacy"
			data-testid="send-note"
			bind:value={note}></textarea>
		<p class="privacy" id="{uid}-privacy">{t('send.privacy')}</p>
		<!-- Empty unless Cloudflare wants to see a tick. -->
		<div class="check" bind:this={checkBox}></div>
		{#if problem}
			<p class="problem" role="alert" data-testid="send-result">
				{parts[0]}{#if parts.length > 1}<a href="mailto:{CONTACT_EMAIL}">{CONTACT_EMAIL}</a>{parts[1]}{/if}
			</p>
		{/if}
		<!-- Not `disabled` while sending: that would drop the keyboard focus. -->
		<button class="submit" aria-disabled={sending} data-testid="send-submit"
			>{t(sending ? 'send.sending' : 'send.submit')}</button
		>
		{@render back()}
	</form>
{/if}

<style>
	h3,
	.thanks {
		margin: 18px 0 8px;
		font-family: var(--font-hand);
		font-size: 1.3rem;
		font-weight: 700;
		line-height: 1.3;
	}
	h3:focus,
	.thanks:focus {
		outline: none;
	}
	fieldset {
		min-width: 0;
		margin: 0 0 14px;
		padding: 0;
		border: 0;
	}
	legend,
	.note {
		display: block;
		padding: 0;
		margin-bottom: 6px;
	}
	/* Same place as the stars on the tree sheet that open this form, so a second tap hits the same star. */
	.rating {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		margin-top: 12px;
	}
	.rating h3 {
		margin: 0;
		font-size: 1.1rem;
		font-weight: 400;
		line-height: normal;
	}
	.hint {
		margin: 2px 0 14px;
		font-size: 0.9rem;
		color: var(--pencil);
	}
	.choices {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.choice {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-width: 44px;
		min-height: 44px;
		padding: 0 12px;
		border: 1.5px solid var(--pencil);
		border-radius: 12px 14px 12px 13px;
		font-family: var(--font-hand);
		font-size: 1.1rem;
	}
	.choice.on {
		border-color: var(--ink);
		background: var(--wash);
	}
	.choice input {
		margin: 0;
		accent-color: var(--ink);
	}
	textarea {
		display: block;
		box-sizing: border-box;
		width: 100%;
		padding: 10px 12px;
		border: 1.5px solid var(--pencil);
		border-radius: 10px 12px 10px 13px;
		background: var(--paper);
		color: var(--ink);
		font-family: var(--font-text);
		/* Smaller than 16px and iPhones zoom in on it. */
		font-size: 1rem;
		line-height: 1.4;
		resize: vertical;
	}
	.privacy {
		margin: 6px 0 14px;
		font-size: 0.9rem;
		color: var(--pencil);
	}
	.check {
		margin-bottom: 14px;
	}
	.check:empty {
		display: none;
	}
	.problem {
		margin: 0 0 14px;
		padding: 8px 12px;
		border-left: 2px solid var(--ink);
		background: var(--tag);
		overflow-wrap: anywhere;
	}
	.problem a {
		color: inherit;
	}
	.submit,
	.back {
		display: block;
		width: 100%;
		min-height: 48px;
		border: 1.5px solid var(--ink);
		border-radius: 12px 14px 12px 16px;
		background: var(--wash);
		color: var(--ink);
		font-family: var(--font-hand);
		font-size: 1.15rem;
		font-weight: 700;
	}
	.back {
		margin-top: 8px;
		border-color: transparent;
		background: none;
		font-weight: 400;
	}
</style>

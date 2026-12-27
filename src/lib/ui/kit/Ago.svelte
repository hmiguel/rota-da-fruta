<script lang="ts">
	import { agoText, dateTimeText } from '../../i18n/index.svelte.ts';

	/** How long ago, very short. The full date shows on hover and is what screen readers say. */
	let { at, now }: { at: string; now: Date } = $props();
</script>

<time datetime={at} title={dateTimeText(at)}
	><span aria-hidden="true">{agoText(at, now)}</span><span class="sr-only">{dateTimeText(at)}</span></time
>

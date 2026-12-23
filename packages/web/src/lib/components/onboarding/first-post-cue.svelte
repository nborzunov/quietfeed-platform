<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'

	/** Above a first Subscription's Posts, until the reader opens one. */
</script>

<div
	class="mt-3 rounded-xl bg-accent-soft/70 px-3 py-2.5 text-sm text-ink"
	data-first-post-cue
>
	<p class="font-bold">{m.onboarding.choosePostTitle}</p>
	<p class="mt-1 leading-relaxed">{m.onboarding.choosePostDescription}</p>
</div>

<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { ArrowClockwiseIcon } from 'phosphor-svelte'
	import type { ClassValue } from 'svelte/elements'
	import { quietButtonClass } from '#lib/reader/styles.ts'

	/**
	 * Something didn't load: the reason (catalog copy from `failureMessage`) and,
	 * when it can help, Try again. Distinct from empty states; never shows API text.
	 */
	let {
		message,
		onRetry,
		busy = false,
		class: className,
	}: {
		message: string
		onRetry?: () => void
		busy?: boolean
		class?: ClassValue
	} = $props()
</script>

<div class={['grid justify-items-start gap-3', className]} aria-busy={busy}>
	<p class="text-base text-accent" role="status">{message}</p>
	{#if onRetry}
		<button
			type="button"
			class={quietButtonClass}
			disabled={busy}
			onclick={onRetry}
		>
			<ArrowClockwiseIcon size={18} aria-hidden="true" />
			<span>{busy ? m.retrying : m.retry}</span>
		</button>
	{/if}
</div>

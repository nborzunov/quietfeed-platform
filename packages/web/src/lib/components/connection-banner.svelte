<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { ArrowClockwiseIcon, WifiSlashIcon } from 'phosphor-svelte'
	import type { Connection } from '#lib/api.ts'
	import { waitPhrase } from '#lib/api-failure.ts'
	import { quietButtonClass } from '#lib/reader/styles.ts'

	/** App-wide notice that the account can't be read; the shell owns retrying. */
	let {
		connection,
		retryAfterSeconds,
		busy,
		onRetry,
	}: {
		connection: Connection
		/** How long the API asked to wait (`rate-limited`). */
		retryAfterSeconds?: number
		busy: boolean
		onRetry: () => void
	} = $props()

	let notice = $derived.by(() => {
		if (connection === 'offline') return m.errors.connectionOffline
		if (connection === 'unavailable') return m.errors.connectionUnavailable
		if (connection === 'rate-limited')
			return m.errors.connectionRateLimited(waitPhrase(retryAfterSeconds))
		if (connection === 'refused') return m.errors.connectionRefused
		return m.errors.connectionUnreachable
	})
</script>

<div
	class="flex flex-wrap items-center gap-x-4 gap-y-2 bg-accent-soft px-4 py-2.5 text-accent"
	data-connection={connection}
>
	<p class="flex min-w-0 flex-1 items-start gap-2 text-base" role="status">
		<WifiSlashIcon size={20} class="mt-0.5 shrink-0" aria-hidden="true" />
		<span>{notice}</span>
	</p>
	<button
		type="button"
		class={quietButtonClass}
		disabled={busy}
		onclick={onRetry}
	>
		<ArrowClockwiseIcon size={16} aria-hidden="true" />
		<span>{busy ? m.retrying : m.retry}</span>
	</button>
</div>

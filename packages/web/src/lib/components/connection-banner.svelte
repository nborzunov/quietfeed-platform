<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { ArrowClockwiseIcon, WifiSlashIcon } from 'phosphor-svelte'
	import type { Connection } from '#lib/api.ts'

	/** App-wide notice that the API is not answering; the shell owns retrying. */
	let {
		connection,
		busy,
		onRetry,
	}: {
		connection: Connection
		busy: boolean
		onRetry: () => void
	} = $props()
</script>

<div
	class="flex flex-wrap items-center gap-x-4 gap-y-2 bg-accent-soft px-4 py-2.5 text-accent"
	data-connection={connection}
>
	<p class="flex min-w-0 flex-1 items-start gap-2 text-base" role="status">
		<WifiSlashIcon size={20} class="mt-0.5 shrink-0" aria-hidden="true" />
		<span>
			{connection === 'offline'
				? m.errors.connectionOffline
				: connection === 'unavailable'
					? m.errors.connectionUnavailable
					: m.errors.connectionUnreachable}
		</span>
	</p>
	<button
		type="button"
		class="inline-flex min-h-10 items-center gap-2 rounded-full px-3 text-sm font-bold text-accent transition-colors duration-(--duration-control) ease-control hover:bg-reader/60 disabled:pointer-events-none disabled:opacity-55"
		disabled={busy}
		onclick={onRetry}
	>
		<ArrowClockwiseIcon size={16} aria-hidden="true" />
		{busy ? m.retrying : m.retry}
	</button>
</div>

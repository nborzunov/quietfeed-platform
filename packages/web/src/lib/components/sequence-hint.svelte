<script lang="ts">
	import KeyHint from '#lib/components/key-hint.svelte'
	import { messages as m } from '#lib/i18n/en.ts'
	import { tooltipClass } from '#lib/reader/styles.ts'
	import type { SequenceHintRow } from '#lib/shortcuts/list.ts'

	/**
	 * The keys that can follow the first key of a sequence ("g" → New posts,
	 * Favorites, …), shown when the reader pauses after it. The ink tooltip
	 * bubble with inverted keycaps; visual only, like every key hint.
	 */
	let { step, rows }: { step: string | null; rows: SequenceHintRow[] } =
		$props()
</script>

{#if step && rows.length > 0}
	<div
		class="pointer-events-none fixed bottom-6 left-1/2 hidden -translate-x-1/2 pointer-fine:block {tooltipClass}"
		aria-hidden="true"
		data-sequence-hint
	>
		<p class="flex items-center gap-2 pb-1.5 text-xs text-canvas/70">
			<KeyHint binding={step} />{m.shortcuts.sequenceHintLabel}
		</p>
		<ul class="grid gap-1">
			{#each rows as row (row.id)}
				<li class="flex items-center gap-3">
					<KeyHint binding={row.key} />{row.label}
				</li>
			{/each}
		</ul>
	</div>
{/if}

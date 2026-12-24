<script lang="ts">
	import type { SearchPiece } from '#lib/api.ts'

	/** Matched text as pieces, always rendered as plain text: no markup of a Post can reach the page. */
	let { pieces }: { pieces: SearchPiece[] } = $props()
</script>

{#each pieces as piece, index (index)}{#if piece.hit}<mark
			class="rounded-sm bg-accent-soft font-bold text-ink"
		>
			{piece.text}
		</mark>{:else}{piece.text}{/if}{/each}

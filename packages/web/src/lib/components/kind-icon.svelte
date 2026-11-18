<script lang="ts">
	import { ArticleIcon, MicrophoneIcon, SquaresFourIcon, VideoCameraIcon } from 'phosphor-svelte'
	import type { SourceKind } from '#lib/api.ts'
	import type { KindFilter } from '#lib/reader/href.ts'
	import { sourceKind } from '#lib/reader/text.ts'

	let {
		kind,
		size = 18,
		weight = 'regular'
	}: {
		kind: KindFilter | SourceKind | undefined
		size?: number
		weight?: 'regular' | 'bold'
	} = $props()

	let resolved = $derived(kind === 'all' ? 'all' : sourceKind(kind))
</script>

{#if resolved === 'all'}
	<SquaresFourIcon {size} {weight} aria-hidden="true" />
{:else if resolved === 'video'}
	<VideoCameraIcon {size} {weight} aria-hidden="true" />
{:else if resolved === 'podcast'}
	<MicrophoneIcon {size} {weight} aria-hidden="true" />
{:else}
	<ArticleIcon {size} {weight} aria-hidden="true" />
{/if}

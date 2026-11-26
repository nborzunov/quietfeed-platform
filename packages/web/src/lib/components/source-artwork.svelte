<script lang="ts">
	import type { SourceKind } from '#lib/api.ts'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import { sourceArtworkUrl } from '#lib/reader/media.ts'

	let { imageUrl, kind }: { imageUrl?: string; kind: SourceKind | undefined } =
		$props()
	let failedSrc = $state<string | null>(null)
	let src = $derived(sourceArtworkUrl(imageUrl, kind))
</script>

<span
	class="grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-sunken text-muted"
	aria-hidden="true"
>
	{#if src && failedSrc !== src}
		{#key src}
			<img
				class={kind === 'podcast'
					? 'size-full object-contain'
					: 'size-full object-cover'}
				{src}
				alt=""
				loading="lazy"
				decoding="async"
				referrerpolicy="no-referrer"
				onerror={() => (failedSrc = src)}
			/>
		{/key}
	{:else}
		<KindIcon {kind} size={24} />
	{/if}
</span>

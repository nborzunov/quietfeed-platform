<script lang="ts">
	import type { SourceKind } from '#lib/api.ts'
	import KindIcon from '#lib/components/kind-icon.svelte'

	let { imageUrl, kind }: { imageUrl?: string; kind: SourceKind | undefined } = $props()
	let failedSrc = $state<string | null>(null)
	let src = $derived(sourceArtwork(imageUrl, kind))

	function sourceArtwork(value: string | undefined, sourceKind: SourceKind | undefined): string | null {
		if (!value) return null
		try {
			const url = new URL(value)
			if (url.protocol !== 'https:') return null
			if (sourceKind === 'video' && url.hostname === 'www.youtube.com' && url.pathname === '/favicon.ico') {
				return null
			}
			if (sourceKind === 'video' && /\/(?:vi|vi_webp)\//.test(url.pathname) && url.hostname === 'i.ytimg.com') {
				return null
			}
			return url.toString()
		} catch {
			return null
		}
	}
</script>

<span class="grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-sunken text-muted" aria-hidden="true">
	{#if src && failedSrc !== src}
		{#key src}
			<img
				class={kind === 'podcast' ? 'size-full object-contain' : 'size-full object-cover'}
				src={src}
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

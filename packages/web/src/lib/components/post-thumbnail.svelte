<script lang="ts">
	import type { SourceKind } from '#lib/api.ts'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import { postThumbnail } from '#lib/reader/media.ts'

	let {
		imageUrl,
		link,
		content,
		kind,
		sizeClass = 'size-16'
	}: {
		imageUrl?: string
		link: string
		content: string
		kind: SourceKind | undefined
		sizeClass?: 'size-12' | 'size-14' | 'size-16'
	} = $props()

	let failed = $state(false)
	let src = $derived(postThumbnail(imageUrl, link, content))
</script>

<span class={['grid shrink-0 place-items-center overflow-hidden rounded-xl bg-sunken text-muted', sizeClass]} aria-hidden="true">
	{#if src && !failed}
		<img
			class={kind === 'podcast' ? 'size-full object-contain' : 'size-full object-cover'}
			src={src}
			alt=""
			loading="lazy"
			decoding="async"
			referrerpolicy="no-referrer"
			onerror={() => (failed = true)}
		/>
	{:else}
		<KindIcon {kind} size={24} />
	{/if}
</span>

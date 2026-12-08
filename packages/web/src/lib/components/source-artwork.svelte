<script lang="ts" module>
	import { SvelteSet } from 'svelte/reactivity'
	import { sourceArtworkUrl } from '#lib/reader/media.ts'
	import type { SourceKind } from '#lib/api.ts'

	/** Artwork URLs that failed to load in this page, shared by every row that shows them. */
	const failedArtwork = new SvelteSet<string>()

	/** Whether the tile shows real artwork rather than the Kind fallback. */
	export function showsArtwork(
		imageUrl: string | undefined,
		kind: SourceKind | undefined,
	): boolean {
		const src = sourceArtworkUrl(imageUrl, kind)
		return !!src && !failedArtwork.has(src)
	}
</script>

<script lang="ts">
	import KindIcon from '#lib/components/kind-icon.svelte'

	let {
		imageUrl,
		kind,
		size = 'md',
	}: {
		imageUrl?: string
		kind: SourceKind | undefined
		/** `md` 3rem (Subscription row), `sm` 2.5rem (compact row in a Topic), `xs` 1.75rem (structure dialog). */
		size?: 'md' | 'sm' | 'xs'
	} = $props()
	let src = $derived(sourceArtworkUrl(imageUrl, kind))
</script>

<span
	class={[
		'grid shrink-0 place-items-center overflow-hidden bg-sunken text-muted',
		size === 'md' && 'size-12 rounded-xl',
		size === 'sm' && 'size-10 rounded-xl',
		size === 'xs' && 'size-7 rounded-lg',
	]}
	aria-hidden="true"
>
	{#if src && showsArtwork(imageUrl, kind)}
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
				onerror={() => failedArtwork.add(src)}
			/>
		{/key}
	{:else}
		<KindIcon {kind} size={size === 'md' ? 24 : size === 'sm' ? 20 : 15} />
	{/if}
</span>

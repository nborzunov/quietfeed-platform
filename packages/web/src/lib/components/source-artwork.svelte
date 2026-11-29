<script lang="ts">
	import type { SourceKind } from '#lib/api.ts'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import { sourceArtworkUrl } from '#lib/reader/media.ts'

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
	let failedSrc = $state<string | null>(null)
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
		<KindIcon {kind} size={size === 'md' ? 24 : size === 'sm' ? 20 : 15} />
	{/if}
</span>

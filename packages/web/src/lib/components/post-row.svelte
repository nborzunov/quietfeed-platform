<script lang="ts" module>
	import type { SourceKind } from '#lib/api.ts'

	/** What a Post row shows; feed items and Digest Posts both fit. */
	export type PostRowItem = {
		postId: string
		title?: string
		link: string
		pubDate: string
		content: string
		contentSnippet: string
		imageUrl?: string
		read: boolean
		favoriteAt?: string
		laterAt?: string
		kind?: SourceKind
		sourceTitle?: string
	}
</script>

<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { ClockIcon, HeartIcon } from 'phosphor-svelte'
	import PostActions from '#lib/components/post-actions.svelte'
	import PostThumbnail from '#lib/components/post-thumbnail.svelte'
	import { formatWhen, plainSnippet } from '#lib/reader/text.ts'

	let {
		item,
		index,
		href,
		selected = false,
		sourceName,
		sourceKind,
		showSource = false,
		podcastArtwork,
		busy,
		onToggle,
		onCollection,
	}: {
		item: PostRowItem
		/** Position in the list, for the staggered entrance. */
		index: number
		href: string
		selected?: boolean
		/** The Source named in the accessible description. */
		sourceName: string
		sourceKind: SourceKind | undefined
		/** Shows the Source on the row, for lists mixing Sources. */
		showSource?: boolean
		podcastArtwork?: string
		busy: boolean
		onToggle: () => void
		onCollection: (collection: 'favorite' | 'later') => void
	} = $props()

	const descriptionId = $props.id()
	let snippet = $derived(plainSnippet(item.contentSnippet))
	let title = $derived(item.title?.trim() || m.untitledPost)
</script>

<li
	class={[
		'motion-rise relative grid grid-cols-[minmax(0,1fr)_auto] items-center rounded-2xl transition-[background-color,box-shadow] duration-(--duration-control) ease-control',
		selected ? 'bg-accent-soft/65' : 'hover:bg-hover',
	]}
	style:--i={index}
>
	<a
		class="absolute inset-0 z-0 rounded-2xl"
		{href}
		aria-current={selected ? 'page' : undefined}
		aria-label={m.openPost(title)}
		aria-describedby={descriptionId}
	></a>
	<span class="sr-only" id={descriptionId}>
		{item.sourceTitle || sourceName}. {item.pubDate
			? formatWhen(item.pubDate) + '.'
			: ''}
		{item.read ? m.read : m.unread}. {item.favoriteAt ? m.inFavorites : ''}
		{item.laterAt ? m.savedForLaterDescription : ''}
	</span>
	<div
		class="pointer-events-none relative z-0 grid min-h-[5.5rem] min-w-0 grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-2 py-3.5 md:px-3"
		aria-hidden="true"
	>
		<PostThumbnail
			imageUrl={item.imageUrl ?? podcastArtwork ?? undefined}
			link={item.link}
			content={item.content}
			kind={item.kind ?? sourceKind}
			sizeClass="size-14"
		/>
		<span class="min-w-0">
			<span
				class={[
					'line-clamp-2 text-[1.0625rem] leading-snug',
					item.read ? 'font-semibold text-muted' : 'font-bold text-ink',
				]}
			>
				{title}
			</span>
			<span
				class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold tracking-wide text-muted"
			>
				{#if showSource}<span class="w-full truncate md:w-auto md:max-w-40">
						{item.sourceTitle}
					</span>{/if}
				{#if item.favoriteAt}<HeartIcon
						size={13}
						weight="fill"
						class="text-accent"
					/>{/if}
				{#if item.laterAt}<ClockIcon
						size={13}
						weight="fill"
						class="text-accent"
					/>{/if}
				{#if item.pubDate}
					<time class="shrink-0 whitespace-nowrap" datetime={item.pubDate}>
						{formatWhen(item.pubDate)}
					</time>
				{/if}
				<span class={item.read ? 'text-muted' : 'font-bold text-accent'}>
					{item.read ? m.read : m.unread}
				</span>
			</span>
			{#if snippet}
				<span class="mt-1.5 line-clamp-2 text-sm leading-relaxed text-muted">
					{snippet}
				</span>
			{/if}
		</span>
	</div>
	<div class="relative z-10 pr-1">
		<PostActions
			{title}
			read={item.read}
			favorite={!!item.favoriteAt}
			later={!!item.laterAt}
			{busy}
			{onToggle}
			{onCollection}
		/>
	</div>
</li>

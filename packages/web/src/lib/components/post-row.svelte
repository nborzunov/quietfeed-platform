<script lang="ts" module>
	import type { MutedBy, SourceKind } from '#lib/api.ts'

	/** What a Post row shows; feed items and Digest Posts both fit. */
	export type PostRowItem = {
		postId: string
		title?: string
		link: string
		pubDate: string
		/** The article HTML, when loaded; rows show without it. */
		content?: string
		contentSnippet: string
		/** A short social Post: its snippet is plain text. */
		short?: boolean
		imageUrl?: string
		read: boolean
		favoriteAt?: string
		laterAt?: string
		kind?: SourceKind
		sourceTitle?: string
		/** Where the reader stopped a video or podcast. */
		playback?: { position: number; duration: number }
		/** How long it takes, in seconds. */
		lengthSeconds?: number
		/** Why it is muted. */
		muted?: MutedBy
	}
</script>

<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { ClockIcon, HeartIcon, SpeakerSlashIcon } from 'phosphor-svelte'
	import PostActions from '#lib/components/post-actions.svelte'
	import { mutedText } from '#lib/muting/text.ts'
	import PostThumbnail from '#lib/components/post-thumbnail.svelte'
	import Tip from '#lib/components/tip.svelte'
	import type { Snippet } from 'svelte'
	import {
		formatFullDateTime,
		formatWhen,
		postLength,
		postSnippet,
	} from '#lib/reader/text.ts'
	import { rowPlayback } from '#lib/reader/playback.ts'

	let {
		item,
		index,
		href,
		selected = false,
		sourceName,
		sourceKind,
		showSource = false,
		podcastArtwork,
		artwork = true,
		busy,
		onToggle,
		onCollection,
		onMute,
		onUnmute,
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
		/** False when no Post in the list has artwork: the row drops the artwork lane. */
		artwork?: boolean
		busy: boolean
		onToggle: () => void
		onCollection: (collection: 'favorite' | 'later') => void
		/** Adds Mute posts like this… to the menu. */
		onMute?: () => void
		onUnmute?: () => void
	} = $props()

	const descriptionId = $props.id()
	let snippet = $derived(postSnippet(item))
	let title = $derived(item.title?.trim() || m.untitledPost)
	let progress = $derived(rowPlayback(item.kind ?? sourceKind, item.playback))
	/** A started video or episode shows its progress instead. */
	let length = $derived(progress ? '' : postLength(item))
</script>

{#snippet bar(trackClass: string)}
	<span
		class="block h-0.75 overflow-hidden rounded-full {trackClass}"
		data-playback-bar
	>
		<span
			class="block h-full rounded-full bg-accent"
			style:width="{(progress?.share ?? 0) * 100}%"
		></span>
	</span>
{/snippet}

<!--
	Detail behind a tooltip (DESIGN.md → Tooltips). The row is one link under a
	pointer-transparent body, so the trigger is a second, unfocusable link to the
	same Post: hovering shows the tooltip, a click still opens the Post. Screen
	readers get the same detail from the row's description.
-->
{#snippet detail(content: string, body: Snippet)}
	<Tip {content}>
		{#snippet trigger({ props })}<a
				{...props}
				{href}
				tabindex="-1"
				class="pointer-events-auto inline-flex shrink-0 items-center whitespace-nowrap"
				data-row-detail
			>
				{@render body()}
			</a>{/snippet}
	</Tip>
{/snippet}

<li
	class={[
		'reveal-row motion-rise relative grid grid-cols-[minmax(0,1fr)_auto] items-center rounded-2xl transition-[background-color,box-shadow] duration-(--duration-control) ease-control',
		selected ? 'bg-accent-soft/65' : 'hover:bg-hover',
	]}
	style:--i={index}
	data-post-id={item.postId}
>
	<!-- Unread: an accent bar on the row's left edge (owner choice, PR #48 review). -->
	{#if !item.read}
		<span
			class="pointer-events-none absolute top-4 bottom-4 left-1.5 z-0 w-0.75 rounded-full bg-accent"
			data-unread-dot
		></span>
	{/if}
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
		{item.read ? m.read : m.unread}. {item.muted
			? mutedText(item.muted) + '.'
			: ''}
		{item.favoriteAt ? m.inFavorites : ''}
		{item.laterAt ? m.savedForLaterDescription : ''}
		{progress ? m.minutesLeftDescription(progress.minutesLeft) : ''}
		{length ? m.lengthDescription(length) : ''}
	</span>
	<div
		class={[
			'pointer-events-none relative z-0 grid min-h-[5.5rem] min-w-0 items-center gap-x-4 gap-y-1 py-3.5 pr-2 pl-6',
			artwork ? 'grid-cols-[3.5rem_minmax(0,1fr)]' : 'grid-cols-1',
		]}
		aria-hidden="true"
	>
		{#if artwork}
			<span class="relative">
				<PostThumbnail
					imageUrl={item.imageUrl ?? podcastArtwork ?? undefined}
					link={item.link}
					content={item.content}
					kind={item.kind ?? sourceKind}
					sizeClass="size-14"
					quiet
				/>
				{#if progress}<span class="absolute inset-x-1 bottom-1">
						{@render bar('bg-canvas/60')}
					</span>{/if}
			</span>
		{/if}
		<span class="relative min-w-0">
			<span
				class={[
					'line-clamp-2 text-[1.0625rem] leading-snug',
					item.muted
						? 'font-normal text-muted'
						: item.read
							? 'font-semibold text-muted'
							: 'font-bold text-ink',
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
				{#if item.pubDate}
					{#snippet date()}<time datetime={item.pubDate}>
							{formatWhen(item.pubDate)}
						</time>{/snippet}
					{@render detail(formatFullDateTime(item.pubDate), date)}
				{/if}
				{#if item.muted}<span
						class="inline-flex min-w-0 items-center gap-1"
						data-muted
					>
						<SpeakerSlashIcon size={13} class="shrink-0" />
						<span class="truncate">{mutedText(item.muted)}</span>
					</span>{/if}
				{#if item.favoriteAt}
					{#snippet heart()}<HeartIcon size={13} weight="fill" />{/snippet}
					{@render detail(m.inFavoritesMark, heart)}
				{/if}
				{#if item.laterAt}
					{#snippet clock()}<ClockIcon size={13} weight="fill" />{/snippet}
					{@render detail(m.inLaterMark, clock)}
				{/if}
				{#if progress}<span class="shrink-0 whitespace-nowrap" data-time-left>
						{m.minutesLeft(progress.minutesLeft)}
					</span>{/if}
				{#if length}<span class="shrink-0 whitespace-nowrap" data-length>
						{length}
					</span>{/if}
			</span>
			{#if progress && !artwork}<span class="mt-2 block w-28">
					{@render bar('bg-line/80')}
				</span>{/if}
			{#if snippet}
				<span
					class="mt-1.5 line-clamp-2 max-w-prose text-sm leading-relaxed text-muted"
				>
					{snippet}
				</span>
			{/if}
		</span>
	</div>
	<div class="reveal-actions relative z-10 pr-1">
		<PostActions
			{title}
			read={item.read}
			favorite={!!item.favoriteAt}
			later={!!item.laterAt}
			link={item.link}
			{busy}
			{onToggle}
			{onCollection}
			muted={!!item.muted}
			{onMute}
			{onUnmute}
		/>
	</div>
</li>

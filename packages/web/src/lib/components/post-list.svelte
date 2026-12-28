<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import LoadError from '#lib/components/load-error.svelte'
	import EmptyState from '#lib/components/empty-state.svelte'
	import type { Snippet } from 'svelte'
	import type { Attachment } from 'svelte/attachments'
	import { nearEnd } from '#lib/navigation/near-end.ts'
	import CarryOverLink from '#lib/components/search/carry-over.svelte'
	import LoadMoreRow from '#lib/components/load-more-row.svelte'
	import { noTitlesCopy, type CarryOver } from '#lib/search/copy.ts'
	import PostRow from '#lib/components/post-row.svelte'
	import Spinner from '#lib/components/spinner.svelte'
	import Tip from '#lib/components/tip.svelte'
	import { ScrollArea } from 'bits-ui'
	import {
		ArrowLeftIcon,
		ChecksIcon,
		FolderIcon,
		TrayIcon,
	} from 'phosphor-svelte'
	import type { FeedItem, SourceKind } from '#lib/api.ts'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import type { Channels, NotifyChange } from '#lib/notifications/rules.ts'
	import SourceBell from '#lib/components/notifications/source-bell.svelte'
	import UnsubscribeMenu from '#lib/components/unsubscribe-menu.svelte'
	import {
		readerHref,
		SUBSCRIPTIONS_VIEW,
		topicIdOf,
		type KindFilter,
	} from '#lib/reader/href.ts'
	import { integrationHref } from '#lib/help/href.ts'
	import { NEW_POSTS, type OlderPostsNote } from '#lib/reader/post-list.ts'
	import { iconButtonClass, textButtonClass } from '#lib/reader/styles.ts'
	import { kindLabel, postCountLabel } from '#lib/reader/text.ts'
	import { listHasArtwork } from '#lib/reader/media.ts'

	let {
		view,
		onRetry,
		items,
		count,
		listCount,
		podcastArtwork,
		sourceName,
		sourceKind,
		kind,
		selectedPostId,
		error,
		busy,
		loading,
		hasMore,
		loadingMore,
		moreError,
		onLoadMore,
		awaitingOlder,
		olderNotes,
		olderPages,
		onReachEnd,
		canMarkAll,
		markingAll,
		onMarkAll,
		onToggle,
		onCollection,
		heading,
		onUnsubscribe,
		narrowed,
		onMute,
		onMuteSource,
		onUnmute,
		hideShorts,
		onHideShorts,
		notify,
		notifyEmail,
		notifyPush,
		channels,
		onNotify,
		toolbar,
		status,
		refresh,
		emptyDescription,
		emptyAction,
		carryOver,
	}: {
		/** `NEW_POSTS`, a collection (`favorite`, `later`) or a Source link. */
		view: string
		onRetry: () => void
		toolbar: Snippet
		status: Snippet
		/** The Refresh action of a Subscription's list, among the header actions. */
		refresh?: Snippet
		/** Replaces the description of a list without Posts (not of a filtered one). */
		emptyDescription?: string
		/** What to do about a list without Posts (not a filtered one). */
		emptyAction?: Snippet
		/** The title filter has words: global search takes them further. */
		carryOver: CarryOver | null
		items: FeedItem[]
		/** Posts in the list with its filters. */
		count: number
		/** Posts in the list without its filters. */
		listCount: number
		podcastArtwork?: string
		sourceName: string
		sourceKind: SourceKind | undefined
		kind: KindFilter
		/** The open Post, or the row selected after leaving one. */
		selectedPostId: string
		error: string | null
		busy: boolean
		/** The first page is loading. */
		loading: boolean
		hasMore: boolean
		loadingMore: boolean
		moreError: string | null
		/** `retry` after a failed page (Try again); scrolling never retries. */
		onLoadMore: (options?: { retry?: boolean }) => void
		/** The list waits at its end for older Posts (`awaitsOlderPosts`). */
		awaitingOlder: boolean
		/** What the list's end says about its older Posts (`olderPostsNotes`). */
		olderNotes: OlderPostsNote[]
		/** Pages of older Posts that arrived; each lets the row ask again while in view. */
		olderPages: number
		/** The "Loading older posts…" row came into view. */
		onReachEnd: () => void
		canMarkAll: boolean
		markingAll: boolean
		onMarkAll: () => void
		onCollection: (postId: string, collection: 'favorite' | 'later') => void
		onToggle: (postId: string) => void
		heading: 'h1' | 'h2'
		onUnsubscribe: () => void
		/** The reader narrowed the list; muted Posts alone don't. */
		narrowed: boolean
		/** Opens the Mute rule form for a Post's Subscription. */
		onMute: (item: FeedItem) => void
		/** Opens it for the open Subscription. */
		onMuteSource: () => void
		onUnmute: (postId: string) => void
		/** The open Subscription's switch; undefined without Shorts. */
		hideShorts: boolean | undefined
		onHideShorts: (hide: boolean) => void
		notify: boolean
		notifyEmail: boolean
		notifyPush: boolean
		/** The global channels. */
		channels: Channels
		onNotify: (change: NotifyChange) => void
	} = $props()

	/** A Topic's note names its Sources; a Subscription's is about itself. */
	function noteText(note: OlderPostsNote): string {
		if (note.kind === 'partial') return m.partialHistory[note.platform]
		if (note.kind === 'unreachable')
			return note.sources.length > 0
				? m.olderPostsUnreachableFrom(note.sources)
				: m.olderPostsUnreachable
		return note.sources.length > 0
			? m.olderPostsFailedFrom(note.sources)
			: m.olderPostsFailed
	}

	let newPosts = $derived(view === NEW_POSTS)
	let collection = $derived(view === 'favorite' || view === 'later')
	/** A Topic's list: the Posts of every Subscription under it. */
	let topic = $derived(topicIdOf(view) !== null)
	let subscription = $derived(!newPosts && !collection && !topic)
	let withArtwork = $derived(listHasArtwork(items, podcastArtwork))
	let countLabel = (value: number) =>
		newPosts ? m.unreadPostCount(value) : postCountLabel(value)
	let listHref = $derived(readerHref({ kind, source: SUBSCRIPTIONS_VIEW }))
	/** A search or filter narrows the list: the count then stays in view. */
	let filtered = $derived(narrowed && count !== listCount)
	/** The list has Posts, all of them muted and hidden. */
	let allMuted = $derived(
		(subscription || topic) && !narrowed && count === 0 && listCount > 0,
	)

	/** After leaving a Post, its row (or the next unread one) is selected and in view. */
	function revealSelected(postId: string): Attachment<HTMLElement> {
		return (node) => {
			if (!postId) return
			const row = node.querySelector<HTMLElement>(
				`[data-post-id="${CSS.escape(postId)}"]`,
			)
			if (!row || row.offsetParent === null) return
			row.scrollIntoView({ block: 'nearest' })
			row.querySelector<HTMLElement>('a')?.focus({ preventScroll: true })
		}
	}
</script>

<div class="flex h-full min-h-0 flex-col">
	<header class="shrink-0 border-b border-line/70 px-4 pt-5 pb-3 md:px-5">
		<div class="flex items-start justify-between gap-3">
			<!-- Mobile: Back to the Subscriptions list, where the New posts control sits. -->
			<a
				href={listHref}
				class="{iconButtonClass} mt-0.5 md:hidden"
				aria-label={m.backToSubscriptionList}
			>
				<ArrowLeftIcon size={19} aria-hidden="true" />
			</a>
			{#if subscription || topic}
				<Tip content={m.backToNewPosts} side="bottom" shortcut="go.newPosts">
					{#snippet trigger({ props })}<a
							{...props}
							href={readerHref({ kind })}
							class="{iconButtonClass} mt-0.5 max-md:hidden"
							aria-label={m.backToNewPosts}
						>
							<ArrowLeftIcon size={19} aria-hidden="true" />
						</a>{/snippet}
				</Tip>
			{/if}
			<div class="min-w-0 flex-1">
				<svelte:element
					this={heading}
					class="flex min-w-0 items-center gap-2 text-xl font-bold text-ink"
				>
					{#if newPosts}<span class="text-muted">
							<TrayIcon size={18} aria-hidden="true" />
						</span>{:else if topic}<span class="text-muted">
							<FolderIcon size={18} aria-hidden="true" />
						</span>{:else if subscription}<span class="text-muted">
							<KindIcon kind={sourceKind} />
						</span><span class="sr-only">
							{kindLabel(sourceKind)}
						</span>{/if}
					{#if !error && !loading && !filtered}
						<!-- The count lives in the title's tooltip (DESIGN.md → Tooltips); a search or filter keeps it in view. -->
						<Tip content={countLabel(count)} focusable side="bottom">
							{#snippet trigger({ props })}<span
									{...props}
									class="truncate rounded-md"
									data-list-title
								>
									{sourceName}
								</span>{/snippet}
						</Tip>
					{:else}
						<span class="truncate">{sourceName}</span>
					{/if}
				</svelte:element>
				{#if !error && !loading}
					<!-- Screen readers always hear the count; sighted readers see it only while filtered. -->
					<p class={filtered ? 'mt-1 text-sm text-muted' : 'sr-only'}>
						{filtered
							? m.filteredCount(count, countLabel(listCount))
							: countLabel(count)}
					</p>
				{/if}
			</div>
			{#if !collection}
				<div class="flex shrink-0 items-center">
					{@render refresh?.()}
					<Tip
						content={m.markAllAsRead}
						side="bottom"
						shortcut="list.markAllRead"
					>
						{#snippet trigger({ props })}<button
								{...props}
								type="button"
								class={iconButtonClass}
								aria-label={markingAll ? m.markingAllAsRead : m.markAllAsRead}
								disabled={!canMarkAll || markingAll || busy}
								onclick={onMarkAll}
							>
								{#if markingAll}<Spinner />{:else}<ChecksIcon
										size={19}
										aria-hidden="true"
									/>{/if}
							</button>{/snippet}
					</Tip>
					{#if subscription}
						<SourceBell
							{sourceName}
							{notify}
							email={notifyEmail}
							push={notifyPush}
							{channels}
							disabled={busy}
							onChange={onNotify}
						/>
						<UnsubscribeMenu
							disabled={busy}
							label={m.unsubscribeSource(sourceName)}
							{sourceName}
							{onUnsubscribe}
							onMute={onMuteSource}
							{hideShorts}
							{onHideShorts}
						/>
					{/if}
				</div>
			{/if}
		</div>
		{@render status()}
		{@render toolbar()}
	</header>

	{#if error}
		<LoadError class="px-4 py-6 md:px-6" message={error} {busy} {onRetry} />
	{:else if loading && items.length === 0}
		<p class="sr-only" role="status">{m.loadingPosts}</p>
		<div class="px-4 py-4 md:px-6" aria-hidden="true">
			{#each [0, 1, 2, 3, 4, 5] as index (index)}
				<div
					class="motion-rise grid gap-2 border-b border-line py-4"
					style:--i={index}
				>
					<div class="h-3 w-16 rounded-full bg-sunken"></div>
					<div class="h-4 w-4/5 rounded-full bg-hover"></div>
					<div class="h-3 w-2/5 rounded-full bg-sunken"></div>
				</div>
			{/each}
		</div>
	{:else if items.length === 0 && carryOver && !awaitingOlder && olderNotes.length === 0}
		{@const copy = noTitlesCopy(view, carryOver)}
		<EmptyState
			class="min-h-0 flex-1 overflow-y-auto"
			illustration="search"
			title={copy.title}
			description={copy.description}
		>
			<CarryOverLink to={carryOver} variant="button" />
		</EmptyState>
	{:else if items.length === 0 && !awaitingOlder && olderNotes.length === 0}
		<EmptyState
			class="min-h-0 flex-1 overflow-y-auto"
			illustration={listCount > 0
				? 'search'
				: view === 'favorite'
					? 'favorites'
					: view === 'later'
						? 'later'
						: 'posts'}
			title={allMuted
				? m.muting.allMuted
				: listCount > 0
					? m.noMatchingPosts
					: newPosts
						? m.allCaughtUp
						: view === 'favorite'
							? m.noFavoritesYet
							: view === 'later'
								? m.nothingSavedForLater
								: m.noPostsYet}
			description={allMuted
				? m.muting.allMutedDescription
				: listCount > 0
					? m.clearYourFilters
					: (emptyDescription ??
						(newPosts
							? m.allCaughtUpDescription
							: topic
								? m.topics.topicHasNoPostsYet
								: view === 'favorite'
									? m.addAPostToFavoritesFromItsOptionsMenu
									: view === 'later'
										? m.saveAPostForLaterFromItsOptionsMenu
										: m.thisSubscriptionHasNoPostsYet))}
		>
			{#if listCount === 0}{@render emptyAction?.()}{/if}
		</EmptyState>
	{:else}
		<ScrollArea.Root class="min-h-0 flex-1">
			<ScrollArea.Viewport class="h-full w-full" data-scroll-viewport>
				<ul
					class="px-3 py-2"
					{@attach revealSelected(selectedPostId)}
					aria-busy={loading}
				>
					{#each items as item, index (item.postId)}
						<PostRow
							{item}
							{index}
							href={readerHref({
								kind,
								source: view,
								post: item.postId,
							})}
							selected={item.postId === selectedPostId}
							{sourceName}
							{sourceKind}
							showSource={!subscription}
							{podcastArtwork}
							artwork={withArtwork}
							{busy}
							onToggle={() => onToggle(item.postId)}
							onMute={item.subscribed ? () => onMute(item) : undefined}
							onUnmute={() => onUnmute(item.postId)}
							onCollection={(collection) =>
								onCollection(item.postId, collection)}
						/>
					{/each}
					{#if hasMore || loadingMore || moreError}
						<LoadMoreRow
							shown={items.length}
							{loading}
							{loadingMore}
							{moreError}
							{onLoadMore}
						/>
					{:else if awaitingOlder}
						<li
							class="grid min-h-16 place-items-center py-3"
							data-older-posts
							{@attach nearEnd(onReachEnd, items.length, olderPages)}
						>
							<span
								class="inline-flex items-center gap-2 text-sm text-muted"
								role="status"
							>
								<Spinner size={16} />{m.loadingOlderPosts}
							</span>
						</li>
					{/if}
					{#each olderNotes as note (note.kind)}
						<li
							class="grid min-h-16 place-items-center px-4 py-3"
							data-older-posts-note={note.kind}
						>
							<p
								class="max-w-prose text-center text-sm text-muted"
								role="status"
							>
								{noteText(note)}
								{#if note.kind === 'partial'}
									<a
										href={integrationHref(note.platform)}
										class={textButtonClass}
									>
										{m.help.integrations.about(
											m.help.integrations.pages[note.platform].title,
										)}
									</a>
								{/if}
							</p>
						</li>
					{/each}
					{#if carryOver && !hasMore && !loadingMore && !moreError && !awaitingOlder}
						<li><CarryOverLink to={carryOver} variant="row" /></li>
					{/if}
				</ul>
			</ScrollArea.Viewport>
			<ScrollArea.Scrollbar
				orientation="vertical"
				class="flex w-2 touch-none p-0.5 select-none"
			>
				<ScrollArea.Thumb class="flex-1 rounded-full bg-faint" />
			</ScrollArea.Scrollbar>
		</ScrollArea.Root>
	{/if}
</div>

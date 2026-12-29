<script lang="ts">
	import { scrollMemory } from '#lib/navigation/scroll-memory.ts'
	import { messages as m } from '#lib/i18n/en.ts'
	import ButtonIcon from '#lib/components/button-icon.svelte'
	import {
		afterNavigate,
		beforeNavigate,
		goto,
		invalidateAll,
		replaceState,
	} from '$app/navigation'
	import { navigating, page } from '$app/state'
	import {
		ArticleIcon,
		ArrowRightIcon,
		MicrophoneIcon,
		VideoCameraIcon,
	} from 'phosphor-svelte'
	import { onDestroy, onMount } from 'svelte'
	import type { Attachment } from 'svelte/attachments'
	import { ORGANIZED_SORT, showTopicsChange } from '#lib/reader/filters.ts'
	import { topicShortcuts } from '#lib/topics/shortcuts.ts'
	import { columnView, shownFeeds, type ColumnView } from '#lib/topics/tree.ts'
	import StructureDialog from '#lib/components/topics/structure-dialog.svelte'
	import {
		createReaderSession,
		latestOpenedPost,
		listViewOf,
	} from '#lib/reader/session.ts'
	import {
		awaitsOlderPosts,
		isNarrowed,
		olderPostsNotes,
		listSummary,
		NEW_POSTS,
		UNDO_MS,
	} from '#lib/reader/post-list.ts'
	import AddSourceDialog from '#lib/components/add-source-dialog.svelte'
	import ReaderToolbar from '#lib/components/reader-toolbar.svelte'
	import RefreshStatus from '#lib/components/refresh-status.svelte'
	import RefreshError from '#lib/components/refresh-error.svelte'
	import EmptyState from '#lib/components/empty-state.svelte'
	import ReaderWaiting from '#lib/components/reader-waiting.svelte'
	import PostList from '#lib/components/post-list.svelte'
	import PostReader from '#lib/components/post-reader.svelte'
	import Rail from '#lib/components/rail.svelte'
	import SourceColumn from '#lib/components/source-column.svelte'
	import FirstPostCue from '#lib/components/onboarding/first-post-cue.svelte'
	import FirstRunWelcome from '#lib/components/onboarding/first-run-welcome.svelte'
	import UndoToast from '#lib/components/undo-toast.svelte'
	import LoadError from '#lib/components/load-error.svelte'
	import { unreadTotal } from '#lib/reader/unread.ts'
	import {
		applyLiveFeeds,
		applyLiveItems,
		isRefreshing,
		listShowsSources,
		olderPostsLoading,
		pendingPostCount,
	} from '#lib/reader/live.ts'
	import { muting } from '#lib/muting/state.ts'
	import NewPostsBar from '#lib/components/new-posts-bar.svelte'
	import { notificationFeed } from '#lib/notifications/feed.ts'
	import {
		readerHref,
		routeKey,
		SUBSCRIPTIONS_VIEW,
		topicIdOf,
	} from '#lib/reader/href.ts'
	import {
		primaryButtonClass,
		introFeatureClass,
		quietButtonClass,
		textButtonClass,
	} from '#lib/reader/styles.ts'
	import { sourceHost, sourceKind, sourceTitle } from '#lib/reader/text.ts'
	import { postLinks } from '#lib/reader/post-link.ts'
	import { readerShortcuts } from '#lib/reader/shortcuts.ts'
	import {
		arrowsFree,
		focusVisibleSearch,
		readerHasFocus,
	} from '#lib/shortcuts/focus.ts'
	import { withFullArticle } from '#lib/reader/full-article.ts'
	import { createPagePlayer } from '#lib/reader/player.svelte.ts'
	import { finePointer } from '#lib/shortcuts/pointer.ts'
	import { shortcuts, useShortcuts } from '#lib/shortcuts/state.ts'
	import type { KindFilter } from '#lib/reader/href.ts'
	import { searchOverlay } from '#lib/search/overlay.ts'
	import { carryOver } from '#lib/search/copy.ts'
	import type { PageProps } from './$types'
	/**
	 * Back and Forward bring back where each pane was scrolled (DESIGN.md →
	 * Scroll position): the Subscriptions column, the Post list and the open Post.
	 */
	const scroll = scrollMemory({
		column: '[data-column-viewport]',
		posts: '[data-scroll-viewport]',
		post: '[data-reader]',
	})
	export const snapshot = { capture: scroll.capture, restore: scroll.restore }
	onMount(() => scroll.track())
	beforeNavigate(() => scroll.freeze())
	afterNavigate(() => scroll.resume())

	let { data }: PageProps = $props()
	/**
	 * The reader's state and the rules between its parts (`session.ts`): this
	 * page renders the stores, passes actions on and reports its lifecycle.
	 */
	const session = createReaderSession(() => data, {
		navigate: goto,
		reloadPage: invalidateAll,
		replaceUrl: (url) => replaceState(url, page.state),
	})
	const {
		reader,
		postList,
		topics,
		structure,
		filters,
		sourceFilters,
		onboarding,
		live,
		playback,
		fullArticle,
		scopeFeeds,
		selectKind,
	} = session
	/** The Post list the page shows; the mobile Subscriptions list keeps New posts beside it. */
	let listView = $derived(listViewOf(data.source))
	/** Mute posts like this…, for a Post's or a list row's Subscription. */
	const muteLike = (post: { rssLink: string; sourceTitle?: string }) =>
		muting.startRule({ rssLink: post.rssLink, title: post.sourceTitle })
	const followed = (feed: { rssLink: string; feedTitle?: string }) => ({
		rssLink: feed.rssLink,
		title: feed.feedTitle,
	})
	/** The open Topic's id, when the list is a Topic's. */
	let openTopicId = $derived(topicIdOf(listView))
	const player = createPagePlayer(playback)
	const playerShortcuts: Attachment = () =>
		useShortcuts(playback.shortcuts({ readerHasFocus, arrowsFree }))
	let accountId = $derived(data.account?.id)
	/** Keeps the Subscriptions badge and the reader live while signed in. */
	const trackUnread: Attachment = () => {
		const id = accountId
		if (id) return session.connect(id)
	}
	/** Gives the session the page's data, now and whenever it changes. */
	const trackData: Attachment = () => session.received()
	const releaseSession: Attachment = () => session.release
	let liveFeeds = $derived(applyLiveFeeds(data.feeds, $live))
	let liveItems = $derived(applyLiveItems($postList.items, $live))
	let newPostCount = $derived(
		pendingPostCount(
			$live,
			listView,
			$postList.items,
			scopeFeeds(data.feeds),
			data.kind,
		),
	)
	afterNavigate(() => session.arrived(page.url))
	/** The column's rows for each Kind tab: the Topic tree or the flat list. */
	let columnsByKind = $derived.by(() => {
		const input = {
			feeds: liveFeeds,
			tree: $topics.tree,
			filters: $sourceFilters,
			collapsed: $topics.collapsed,
		}
		const kinds: KindFilter[] = ['all', 'posts', 'video', 'podcast']
		return Object.fromEntries(
			kinds.map((kind) => [kind, columnView({ ...input, kind })]),
		) as Record<KindFilter, ColumnView>
	})
	/** The Subscriptions in the column's order, for the next and previous keys. */
	let visibleFeeds = $derived(shownFeeds(columnsByKind[data.kind].rows))
	/**
	 * Why Topics can't be changed now: their load failed. A failed action is a
	 * toast instead (DESIGN.md → Toasts), so this line only states a condition.
	 */
	let topicMessage = $derived(
		data.topicsError ? m.topics.loadFailed(data.topicsError) : '',
	)
	let openTopic = $derived(
		openTopicId
			? ($topics.tree.topics.find((topic) => topic.id === openTopicId) ?? null)
			: null,
	)
	onDestroy(session.dispose)
	/** The reader's keyboard shortcuts; each reads the view when its key is pressed. */
	const readerKeys: Attachment = () =>
		useShortcuts({
			...topicShortcuts(
				() => {
					const focused =
						document.activeElement?.closest<HTMLElement>('[data-topic-id]')
					const feedTopic = $topics.tree.subscriptions.find(
						(place) => place.rssLink === listView,
					)
					return {
						focusedTopicId: focused?.dataset.topicId ?? null,
						openTopicId,
						openFeedTopicId: feedTopic?.topicId ?? null,
						showTopics: $sourceFilters.showTopics,
					}
				},
				{
					toggle: topics.toggle,
					setShowTopics: (showTopics) =>
						sourceFilters.set(showTopicsChange($sourceFilters, showTopics)),
					openStructure: topics.openStructure,
				},
			),
			...readerShortcuts(
				() => ({
					kind: data.kind,
					source: listView,
					post: data.post,
					focusPostId: $postList.focusPostId,
					focusIsNext: $postList.focusIsNext,
					items: liveItems,
					openPost: selectedPost,
					hasMore: !!$postList.nextCursor,
					feeds: visibleFeeds,
					openFeed: selectedFeed,
					canMarkAll: summary.canMarkAll && !$postList.markingAll,
					// The toast shows only beside the list, not over an open Post.
					canUndo: !!$postList.undo && !data.post,
					busy: $reader.busy,
					refreshing: isRefreshing($live, listView, selectedFeed),
					now: $reader.now,
				}),
				{
					navigate: (href) => void goto(href),
					toggleRead: (postId) => void reader.toggleRead(postId),
					toggleCollection: (postId, collection) =>
						void reader.toggleCollection(postId, collection),
					refresh: () => void reader.refresh(),
					addSource: () => reader.setAddOpen(true),
					selectKind: (kind: KindFilter) => selectKind(kind),
					focusSearch: focusVisibleSearch,
					openOriginal: (url) =>
						void window.open(url, '_blank', 'noopener,noreferrer'),
					copyLink: (url) => void postLinks.copy(url),
					markAllRead: () => void postList.markAllRead(),
					undo: () => void postList.undo(),
					loadMore: () => void postList.loadMore(),
				},
			),
		})

	let selectedFeed = $derived(
		liveFeeds.find((feed) => feed.rssLink === listView) ?? null,
	)
	/** Nothing followed yet: the welcome takes the place of the column and the list. */
	let welcoming = $derived(
		$onboarding.step === 'subscribe' &&
			listView === NEW_POSTS &&
			data.feeds.length === 0 &&
			!data.error,
	)
	/** The first Subscriptions, while no Post of theirs has been opened. */
	let guidedFeeds = $derived(
		$onboarding.step === 'open-post'
			? liveFeeds.filter((feed) => $onboarding.sources.includes(feed.rssLink))
			: [],
	)
	/** The guided Subscription whose Post list is open. */
	let guidedFeed = $derived(
		guidedFeeds.find((feed) => feed.rssLink === listView) ?? null,
	)
	/** Where an empty New posts sends a new reader: a Subscription with Posts first. */
	let continueFeed = $derived(
		listView === NEW_POSTS
			? (guidedFeeds.find((feed) => feed.postCount > 0) ??
					guidedFeeds[0] ??
					null)
			: null,
	)
	/** The open Post with the list's and other tabs' latest read, Favorite and Later. */
	let selectedPost = $derived(
		latestOpenedPost(
			{
				openedPost: withFullArticle(data.openedPost, $fullArticle),
				post: data.post,
			},
			liveItems,
			$live,
		),
	)
	let openTitle = $derived(
		openTopicId
			? (openTopic?.name ?? m.topics.topicUnavailable)
			: listView === NEW_POSTS
				? m.newPosts
				: listView === 'favorite'
					? m.favorites
					: listView === 'later'
						? m.later
						: selectedFeed
							? sourceTitle(selectedFeed.feedTitle, selectedFeed.rssLink)
							: listView.startsWith('r_')
								? m.sourceUnavailable
								: sourceHost(listView),
	)
	/** The Subscriptions list is the main view: mobile's list, or an empty library. */
	let listIsMain = $derived(
		data.source === SUBSCRIPTIONS_VIEW ||
			(data.source === NEW_POSTS && data.feeds.length === 0),
	)
	let documentTitle = $derived.by(() => {
		const postTitle = selectedPost?.title?.trim()
		if (postTitle) return postTitle
		if (data.source === SUBSCRIPTIONS_VIEW) return m.subscriptions
		return openTitle
	})
	let openingSource = $derived.by(() => {
		const next = navigating.to
		if (!next || next.url.pathname !== '/') return false
		const nextSource = next.url.searchParams.get('source') ?? ''
		return nextSource !== data.source && nextSource !== routeKey(data.source)
	})
	/** The open list's counts and what its header allows. */
	let summary = $derived(
		listSummary({
			view: listView,
			state: $postList,
			filters: $filters,
			kind: data.kind,
			feeds: scopeFeeds(liveFeeds),
			items: liveItems,
		}),
	)
	/** The open list ends with "Loading older posts…" while a Source it shows loads them. */
	let awaitingOlder = $derived.by(() => {
		const feeds = scopeFeeds(liveFeeds)
		const loading = feeds
			.filter((feed) => olderPostsLoading($live, feed.rssLink, feed))
			.map((feed) => feed.rssLink)
		return awaitsOlderPosts({
			view: listView,
			state: $postList,
			filters: $filters,
			kind: data.kind,
			sourceLoading:
				loading.length > 0 &&
				listShowsSources(listView, feeds, data.kind, loading),
		})
	})
	/** The open list's end says when its Sources' older Posts failed. */
	let olderNotes = $derived(
		olderPostsNotes({
			view: listView,
			state: $postList,
			filters: $filters,
			kind: data.kind,
			feeds: scopeFeeds(liveFeeds),
		}),
	)
	let backHref = $derived(readerHref({ kind: data.kind, source: data.source }))
</script>

<svelte:head>
	<title>{documentTitle}</title>
</svelte:head>

{#if !data.account && data.connection}
	<!-- The account couldn't be read (the banner above says why and retries):
	     wait calmly instead of showing the signed-out intro. -->
	<ReaderWaiting
		title={m.errors.readerWaitingTitle}
		description={m.errors.readerWaitingDescription}
	/>
{:else if !data.account}
	<main
		id="reader"
		tabindex="-1"
		class="grid min-h-[100dvh] outline-none md:grid-cols-[minmax(0,1.15fr)_minmax(16rem,0.85fr)]"
	>
		<section
			class="flex flex-col justify-between px-5 py-7 sm:px-8 md:px-14 md:py-12"
		>
			<a
				href="/"
				class="inline-flex min-h-11 w-fit items-center rounded-full px-3 text-base font-bold text-ink transition-colors duration-(--duration-control) ease-control hover:bg-hover"
			>
				{m.mediaCrawler}
			</a>
			<div class="max-w-xl py-14 md:py-24">
				<p
					class="inline-flex rounded-full bg-accent-soft px-3 py-1 text-xs font-bold uppercase tracking-[0.14em] text-accent"
				>
					{m.yourReadingSpace}
				</p>
				<h1
					class="mt-5 text-4xl font-bold leading-[1.08] tracking-tight text-ink sm:text-5xl md:text-6xl"
				>
					{m.everythingYouFollowInOneReader}
				</h1>
				<p class="mt-5 max-w-[42ch] text-lg leading-relaxed text-muted">
					{m.readerIntroduction}
				</p>
				<a href="/sign-in" class="{primaryButtonClass} mt-8">
					<span>{m.signIn}</span>
					<ButtonIcon>
						<ArrowRightIcon size={17} weight="regular" aria-hidden="true" />
					</ButtonIcon>
				</a>
			</div>
			<p class="text-sm font-medium text-muted">
				{m.readerTagline}
			</p>
		</section>
		<aside
			class="flex flex-col justify-center gap-3 bg-sunken px-5 py-8 sm:px-8 md:min-h-[100dvh] md:px-10 md:py-14"
			aria-label={m.supportedSubscriptions}
		>
			<p class="mb-2 text-sm font-bold uppercase tracking-[0.14em] text-muted">
				{m.whatYouCanFollow}
			</p>
			<div class="grid gap-2.5">
				<div class={introFeatureClass}>
					<span
						class="grid size-11 place-items-center rounded-xl bg-accent-soft text-accent"
					>
						<ArticleIcon size={22} weight="regular" aria-hidden="true" />
					</span>
					<span>
						<span class="block text-base font-bold text-ink">
							{m.posts}
						</span><span class="block text-sm text-muted">
							{m.articlesAndRSSFeeds}
						</span>
					</span>
				</div>
				<div class={introFeatureClass}>
					<span
						class="grid size-11 place-items-center rounded-xl bg-accent-soft text-accent"
					>
						<VideoCameraIcon size={22} weight="regular" aria-hidden="true" />
					</span>
					<span>
						<span class="block text-base font-bold text-ink">
							{m.video}
						</span><span class="block text-sm text-muted">
							{m.youTubeChannels}
						</span>
					</span>
				</div>
				<div class={introFeatureClass}>
					<span
						class="grid size-11 place-items-center rounded-xl bg-accent-soft text-accent"
					>
						<MicrophoneIcon size={22} weight="regular" aria-hidden="true" />
					</span>
					<span>
						<span class="block text-base font-bold text-ink">
							{m.podcast}
						</span><span class="block text-sm text-muted">
							{m.spotifyShows}
						</span>
					</span>
				</div>
			</div>
		</aside>
	</main>
{:else}
	<div
		{@attach trackUnread}
		{@attach readerKeys}
		{@attach player.track}
		{@attach playerShortcuts}
		{@attach trackData}
		{@attach releaseSession}
		class="app-shell mobile-app-shell"
	>
		<Rail
			view={data.source}
			email={data.account.email}
			searchEnabled={data.account.searchEnabled}
			addOpen={$reader.add.open}
			unread={$unreadTotal}
			notificationUnread={$notificationFeed.unreadCount}
			signingOut={$reader.signingOut}
			shortcutsAvailable={$finePointer}
			onShortcuts={() => shortcuts.setListOpen(true)}
			onSearch={searchOverlay.request}
			onAdd={() => reader.setAddOpen(true)}
			onSignOut={reader.signOut}
		/>
		<main
			id="reader"
			tabindex="-1"
			class="order-1 flex h-full min-h-0 flex-col outline-none md:order-2"
		>
			{#if navigating.to}
				<div
					class="relative h-0.5 shrink-0 overflow-hidden bg-accent-soft"
					aria-hidden="true"
				>
					<div
						class="motion-sweep absolute inset-y-0 left-0 w-1/3 bg-accent"
					></div>
				</div>
			{/if}
			{#if topicMessage}
				<p
					class="shrink-0 bg-accent-soft px-4 py-2 text-base text-accent"
					role="status"
				>
					{topicMessage}
				</p>
			{/if}
			<div
				class="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] md:grid-cols-[19rem_minmax(0,1fr)] xl:grid-cols-[21rem_minmax(0,1fr)] 2xl:grid-cols-[23rem_minmax(0,1fr)]"
			>
				<aside
					class={[
						'h-full min-h-0 overflow-hidden bg-canvas md:border-r md:border-line',
						welcoming
							? 'hidden'
							: listIsMain && !openingSource
								? 'flex flex-col'
								: 'hidden md:flex md:flex-col',
					]}
					aria-label={m.subscriptions}
				>
					<div class="min-h-0 flex-1">
						<SourceColumn
							{columnsByKind}
							topics={$topics}
							topicActions={topics}
							carryOver={carryOver($sourceFilters.search, data.account)}
							ordered={$sourceFilters.showTopics &&
								$sourceFilters.sort === ORGANIZED_SORT}
							showTopics={$sourceFilters.showTopics}
							topicsAvailable={!data.topicsError}
							totalCount={data.feeds.length}
							notificationUnread={$notificationFeed.unreadCount}
							unreadTotal={$unreadTotal}
							newPostsOpen={data.source === NEW_POSTS}
							primary={listIsMain}
							kind={data.kind}
							source={listView}
							onSelectKind={selectKind}
							error={data.error}
							busy={$reader.busy}
							onRetry={reader.retryPosts}
							onAdd={() => reader.setAddOpen(true)}
							channels={data.channels}
							onNotify={reader.changeNotify}
							onUnsubscribe={reader.unsubscribe}
							onMute={(feed) => muting.startRule(followed(feed))}
							onHideShorts={(feed, hide) =>
								void muting.hideShorts(followed(feed), hide)}
						>
							{#snippet toolbar()}
								<ReaderToolbar
									value={$sourceFilters}
									onChange={sourceFilters.set}
									scope="sources"
									onOrganize={() => topics.openStructure(null)}
									organizeDisabled={!!data.topicsError}
								/>
							{/snippet}
						</SourceColumn>
					</div>
				</aside>
				<section
					class={[
						'relative h-full min-h-0 overflow-hidden bg-reader',
						welcoming
							? 'col-span-full'
							: listIsMain && !openingSource
								? 'hidden md:block'
								: 'block',
					]}
					aria-label={m.posts}
					aria-busy={openingSource}
				>
					{#if openingSource}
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
					{:else if welcoming}
						<FirstRunWelcome
							onAdd={() => reader.setAddOpen(true)}
							onPick={reader.addSuggested}
						/>
					{:else if listView === NEW_POSTS && data.feeds.length === 0 && !data.error}
						<!-- An empty library offers Add in the Subscriptions column beside it. -->
						<EmptyState
							class="grid h-full place-items-center overflow-y-auto"
							title={m.nothingToReadYet}
							description={m.addASourceToBrowseItsPostsVideosOrEpisodes}
						/>
					{:else}
						<!-- From 90rem (1440px) the Post list and the Post sit side by side (three panes with the Subscriptions column); below, the Post replaces the list. -->
						{@const sideBySide = !!data.post || liveItems.length > 0}
						<div
							class={[
								'grid h-full min-h-0 grid-cols-1 grid-rows-[minmax(0,1fr)]',
								sideBySide &&
									'wide:grid-cols-[24rem_minmax(0,1fr)] 3xl:grid-cols-[30rem_minmax(0,1fr)] 4xl:grid-cols-[34rem_minmax(0,1fr)]',
							]}
						>
							<div
								class={[
									'h-full min-h-0',
									sideBySide && 'wide:border-r wide:border-line',
									data.post && 'hidden wide:block',
								]}
							>
								<PostList
									view={listView}
									carryOver={carryOver($filters.search, data.account)}
									onRetry={() => void postList.reload()}
									items={liveItems}
									count={summary.count}
									listCount={summary.listCount}
									narrowed={isNarrowed(listView, data.kind, summary)}
									podcastArtwork={$reader.artwork}
									sourceName={openTitle}
									sourceKind={selectedFeed?.kind}
									kind={data.kind}
									selectedPostId={data.post || $postList.focusPostId}
									error={data.itemsError ?? $postList.error}
									busy={$reader.busy}
									loading={$postList.loading || $postList.view !== listView}
									hasMore={!!$postList.nextCursor}
									loadingMore={$postList.loadingMore}
									moreError={$postList.moreError}
									onLoadMore={(options) => void postList.loadMore(options)}
									{awaitingOlder}
									{olderNotes}
									olderPages={$postList.olderPages}
									onReachEnd={() => void postList.reachEnd()}
									canMarkAll={summary.canMarkAll}
									markingAll={$postList.markingAll}
									onMarkAll={() => void postList.markAllRead()}
									heading={data.post ? 'h2' : 'h1'}
									onCollection={reader.toggleCollection}
									onToggle={reader.toggleRead}
									notify={selectedFeed?.notify ?? false}
									notifyEmail={selectedFeed?.notifyEmail ?? false}
									notifyPush={selectedFeed?.notifyPush ?? false}
									channels={data.channels}
									onNotify={(change) => reader.changeNotify(listView, change)}
									onUnsubscribe={() => reader.unsubscribe(listView)}
									onMute={muteLike}
									onMuteSource={() => {
										if (selectedFeed) muting.startRule(followed(selectedFeed))
									}}
									onUnmute={(postId) => void muting.unmutePost(postId)}
									hideShorts={selectedFeed?.hideShorts}
									onHideShorts={(hide) => {
										if (selectedFeed)
											void muting.hideShorts(followed(selectedFeed), hide)
									}}
									emptyDescription={continueFeed
										? m.onboarding.newPostsDescription
										: undefined}
								>
									{#snippet emptyAction()}
										{#if continueFeed}
											<a
												class={primaryButtonClass}
												href={readerHref({
													kind: sourceKind(continueFeed.kind),
													source: continueFeed.rssLink,
												})}
											>
												{m.onboarding.openSubscription(
													sourceTitle(
														continueFeed.feedTitle,
														continueFeed.rssLink,
													),
												)}
											</a>
										{:else if guidedFeed}
											<button
												type="button"
												class={quietButtonClass}
												onclick={() => reader.setAddOpen(true)}
											>
												{m.onboarding.addAnotherSource}
											</button>
										{/if}
									{/snippet}
									{#snippet toolbar()}
										<ReaderToolbar
											value={$filters}
											onChange={session.changeFilters}
											scope="posts"
											view={listView}
											sources={Array.from(
												new Map(
													$postList.items.map((item) => [
														item.rssLink,
														{
															value: item.rssLink,
															label:
																item.sourceTitle ?? sourceHost(item.rssLink),
														},
													]),
												).values(),
											)}
										/>
									{/snippet}
									{#snippet refresh()}
										{#if selectedFeed}<RefreshStatus
												feed={selectedFeed}
												now={$reader.now}
												busy={$reader.busy}
												refreshing={isRefreshing($live, listView, selectedFeed)}
												onRefresh={reader.refresh}
											/>{/if}
									{/snippet}
									{#snippet status()}
										{#if selectedFeed}<RefreshError
												feed={selectedFeed}
											/>{/if}{#if selectedFeed || listView === NEW_POSTS || openTopic}<NewPostsBar
												count={summary.offersNewPosts ? newPostCount : 0}
												busy={$reader.busy || $postList.loading}
												onShow={session.showNewPosts}
											/>{/if}
										{#if guidedFeed && $postList.view === listView && liveItems.length > 0}
											<FirstPostCue />
										{/if}
									{/snippet}
								</PostList>
							</div>
							{#if !data.post && sideBySide}
								<EmptyState
									class="hidden h-full place-items-center overflow-y-auto wide:grid"
									title={m.choosePostTitle}
									description={m.choosePostDescription}
								/>
							{/if}
							{#if data.post}
								<div class="h-full min-h-0">
									{#if selectedPost}
										<PostReader
											post={selectedPost}
											sourceName={selectedPost.sourceTitle ?? openTitle}
											onSubscribe={() => {
												reader.setAddOpen(true)
												reader.setAddLink(selectedPost!.rssLink)
											}}
											sourceKind={selectedPost.kind ?? selectedFeed?.kind}
											onMute={() => muteLike(selectedPost!)}
											onUnmute={() =>
												void muting.unmutePost(selectedPost!.postId)}
											{backHref}
											busy={$reader.busy}
											onCollection={(collection) =>
												reader.toggleCollection(
													selectedPost!.postId,
													collection,
												)}
											onToggle={() => reader.toggleRead(selectedPost!.postId)}
											playerStart={playback.resumeAt(
												selectedPost.postId,
												// Not the list's copy, which may be older.
												data.openedPost?.playback,
												data.account?.id,
												data.openedPostAskedAt,
											)}
											playerKeys={player.keys}
											onPlayerReport={playback.report}
											onPlayerControls={player.attach}
										/>
									{:else if data.postError}
										<div class="grid h-full place-items-center px-4">
											<LoadError
												message={data.postError}
												busy={$reader.busy}
												onRetry={reader.retryPosts}
											/>
										</div>
									{:else}
										<EmptyState
											title={m.postUnavailable}
											description={m.missingPostDescription}
										>
											<a class={textButtonClass} href={backHref}>
												{m.backToPosts}
											</a>
										</EmptyState>
									{/if}
								</div>
							{/if}
						</div>
					{/if}
					{#if $postList.undo && !data.post}
						<div
							class="pointer-events-none absolute inset-x-3 bottom-3 z-20 mx-auto max-w-120"
						>
							{#key $postList.undo.batchId}
								<UndoToast
									message={m.postsMarkedRead($postList.undo.count)}
									durationMs={UNDO_MS}
									paused={$postList.undo.paused}
									onUndo={() => void postList.undo()}
									onDismiss={postList.dismissUndo}
									onHold={(held) =>
										held ? postList.pauseUndo() : postList.resumeUndo()}
								/>
							{/key}
						</div>
					{/if}
				</section>
			</div>
		</main>
	</div>
	<!-- Always present, so screen readers announce the Undo toast's message. -->
	<p class="sr-only" aria-live="polite" data-undo-announcement>
		{$postList.undo ? m.postsMarkedRead($postList.undo.count) : ''}
	</p>
	<StructureDialog
		view={$structure}
		actions={structure}
		feeds={liveFeeds}
		saving={$topics.saving}
		message={$topics.structure.open ? $topics.message : ''}
	/>
	<AddSourceDialog
		state={$reader.add}
		onOpenChange={(open) =>
			open ? reader.setAddOpen(true) : reader.requestCloseAdd()}
		onKeepEditing={reader.keepAdding}
		onDiscard={reader.discardAdd}
		onLinkInput={reader.setAddLink}
		onLinkPaste={reader.pasteAddLink}
		onPreview={reader.previewSource}
		onChooseFeed={reader.chooseFeed}
		onAdd={reader.subscribeToSource}
	/>
{/if}

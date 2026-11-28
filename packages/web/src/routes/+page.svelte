<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import ButtonIcon from '#lib/components/button-icon.svelte'
	import { afterNavigate, goto, invalidateAll } from '$app/navigation'
	import { navigating, page } from '$app/state'
	import {
		ArticleIcon,
		ArrowRightIcon,
		MicrophoneIcon,
		VideoCameraIcon,
	} from 'phosphor-svelte'
	import { onDestroy, untrack } from 'svelte'
	import { get } from 'svelte/store'
	import type { Attachment } from 'svelte/attachments'
	import { createFilters, filterSources } from '#lib/reader/filters.ts'
	import { createReaderState } from '#lib/reader/state.ts'
	import { createPostList, NEW_POSTS, UNDO_MS } from '#lib/reader/post-list.ts'
	import AddSourceDialog from '#lib/components/add-source-dialog.svelte'
	import ReaderToolbar from '#lib/components/reader-toolbar.svelte'
	import RefreshStatus from '#lib/components/refresh-status.svelte'
	import EmptyState from '#lib/components/empty-state.svelte'
	import ReaderWaiting from '#lib/components/reader-waiting.svelte'
	import PostList from '#lib/components/post-list.svelte'
	import PostReader from '#lib/components/post-reader.svelte'
	import Rail from '#lib/components/rail.svelte'
	import SourceColumn from '#lib/components/source-column.svelte'
	import UndoToast from '#lib/components/undo-toast.svelte'
	import LoadError from '#lib/components/load-error.svelte'
	import { unreadTotal } from '#lib/reader/unread.ts'
	import {
		applyLiveFeeds,
		applyLiveItems,
		createReaderLive,
		isRefreshing,
		pendingPostCount,
	} from '#lib/reader/live.ts'
	import NewPostsBar from '#lib/components/new-posts-bar.svelte'
	import { notificationFeed } from '#lib/notifications/feed.ts'
	import {
		readerHref,
		rememberPostKeys,
		routeKey,
		SUBSCRIPTIONS_VIEW,
		UNREAD_PARAM,
		unreadFromParam,
	} from '#lib/reader/href.ts'
	import {
		primaryButtonClass,
		introFeatureClass,
		textButtonClass,
	} from '#lib/reader/styles.ts'
	import { sourceHost, sourceKind, sourceTitle } from '#lib/reader/text.ts'
	import type { OpenedPost } from '#lib/api.ts'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()
	const reload = async () => {
		await invalidateAll()
		// Fresh page data holds the server's state; drop what it supersedes.
		live.loaded()
		void unreadTotal.refresh()
	}
	/** The open Post list: pages, New posts' leave rules, Mark all as read. */
	const postList = createPostList({
		onChanged: () => {
			void reload()
		},
	})
	/** The Post list the page shows; the mobile Subscriptions list keeps New posts beside it. */
	let listView = $derived(
		data.source === SUBSCRIPTIONS_VIEW ? NEW_POSTS : data.source,
	)
	const reader = createReaderState(() => data, {
		navigate: goto,
		reload,
		onUserPost: (postId, change) => {
			postList.patch(postId, change)
			if ('read' in change) postList.touch(postId)
		},
		onUnsubscribed: () => {
			if (untrack(() => listView) === NEW_POSTS) void postList.reload()
		},
	})
	/** Live counts, refresh status, new Posts and read/Favorite/Later sync. */
	const live = createReaderLive({
		context: () => ({
			account: data.account,
			source: untrack(() => listView),
			items: get(postList).items,
			feeds: data.feeds,
			kind: data.kind,
			request: postList.request,
		}),
	})
	let accountId = $derived(data.account?.id)
	/** Keeps the Subscriptions badge and the reader live while signed in. */
	const trackUnread: Attachment = () => {
		const id = accountId
		if (!id) return
		unreadTotal.start(id)
		const stopLive = live.start()
		return () => {
			stopLive()
			unreadTotal.stop()
		}
	}
	let liveFeeds = $derived(applyLiveFeeds(data.feeds, $live))
	let liveItems = $derived(applyLiveItems($postList.items, $live))
	let newPostCount = $derived(
		pendingPostCount($live, listView, $postList.items, data.feeds, data.kind),
	)
	const filters = createFilters()
	const sourceFilters = createFilters()
	afterNavigate(() => {
		live.loaded()
		if (data.account) {
			sourceFilters.open(data.account.id, 'sources')
			if (
				data.kind !== $sourceFilters.kind &&
				!page.url.searchParams.has('kind')
			)
				void reader.selectKind($sourceFilters.kind)
		}
		// Opening a Post reads its single-Post Notification, every time.
		if (data.account && data.openedPost)
			void notificationFeed.openedPost(data.openedPost.postId)
	})
	/** The list follows the view, its saved filters and the Kind tab. */
	$effect(() => {
		const account = data.account
		if (!account || data.itemsError) return
		const view = listView
		const unread = unreadFromParam(page.url.searchParams.get(UNREAD_PARAM))
		untrack(() =>
			filters.open(account.id, view === NEW_POSTS ? 'new' : view, { unread }),
		)
		void postList.show({
			userId: account.id,
			view,
			filters: $filters,
			kind: data.kind,
		})
	})
	$effect(() => {
		rememberPostKeys($postList.items.map((item) => item.postId))
	})
	/** Podcast artwork for a Source whose Posts have none, once its first page loads. */
	let artworkView: string | null = null
	$effect(() => {
		if ($postList.loading || $postList.view !== listView) return
		if (artworkView === listView) return
		artworkView = listView
		void reader.loadArtwork(
			listView,
			untrack(() => selectedFeed?.kind),
			untrack(() => $postList.items),
		)
	})
	/** Leaving a Post: an article becomes read, and a read Post leaves New posts. */
	let openedId = ''
	$effect(() => {
		const opened = data.openedPost
		const id = data.post && opened ? opened.postId : ''
		if (id === openedId) return
		const left = openedId
		openedId = id
		untrack(() => {
			if (left) void postList.leave(get(live).userPosts[left]?.read)
			if (opened && id) postList.open(opened)
		})
	})
	let visibleFeeds = $derived(filterSources(liveFeeds, $sourceFilters))
	onDestroy(() => {
		reader.dispose()
		postList.dispose()
	})

	let selectedFeed = $derived(
		liveFeeds.find((feed) => feed.rssLink === listView) ?? null,
	)
	/** The open Post with the list's and other tabs' latest read, Favorite and Later. */
	let selectedPost = $derived.by((): OpenedPost | null => {
		const opened = data.openedPost
		if (!opened || opened.postId !== data.post) return null
		const listed = liveItems.find((item) => item.postId === opened.postId)
		const merged: OpenedPost = { ...opened }
		if (listed) {
			merged.read = listed.read
			if (listed.favoriteAt) merged.favoriteAt = listed.favoriteAt
			else delete merged.favoriteAt
			if (listed.laterAt) merged.laterAt = listed.laterAt
			else delete merged.laterAt
			return merged
		}
		return applyLiveItems([merged], $live)[0] ?? merged
	})
	let openTitle = $derived(
		listView === NEW_POSTS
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
	let filtered = $derived(
		!!$filters.search.trim() ||
			(listView !== 'favorite' && listView !== 'later' && $filters.favorites) ||
			(listView !== NEW_POSTS && $filters.unread),
	)
	/** New posts' unread total in the Kind tab, kept live. */
	let newPostsUnread = $derived(
		liveFeeds
			.filter(
				(feed) => data.kind === 'all' || sourceKind(feed.kind) === data.kind,
			)
			.reduce((total, feed) => total + feed.unreadCount, 0),
	)
	/** An unfiltered New posts list that loaded empty is caught up, whatever counts lag. */
	let caughtUp = $derived(
		listView === NEW_POSTS &&
			!filtered &&
			$postList.view === listView &&
			!$postList.loading &&
			!$postList.nextCursor &&
			$postList.items.length === 0,
	)
	let listCounts = $derived(
		listView === NEW_POSTS
			? caughtUp
				? { count: 0, listCount: 0 }
				: {
						count: filtered ? $postList.count : newPostsUnread,
						listCount: newPostsUnread,
					}
			: { count: $postList.count, listCount: $postList.listCount },
	)
	let canMarkAll = $derived(
		!!$postList.foundBefore &&
			(listView === NEW_POSTS
				? liveItems.some((item) => !item.read) || listCounts.count > 0
				: (selectedFeed?.unreadCount ?? 0) > 0),
	)
	let backHref = $derived(readerHref({ kind: data.kind, source: data.source }))
	/** Esc leaves the open Post, unless a dialog, menu or field has it. */
	function closeOnEscape(event: KeyboardEvent) {
		if (event.key !== 'Escape' || event.defaultPrevented || !data.post) return
		const target = event.target as HTMLElement | null
		if (target?.closest('input, textarea, select, [contenteditable="true"]'))
			return
		if (document.querySelector('[role="dialog"], [role="menu"]')) return
		void goto(backHref)
	}
</script>

<svelte:head>
	<title>{documentTitle}</title>
</svelte:head>

<svelte:window onkeydown={closeOnEscape} />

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
				{m.threeWaysToFollow}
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
		class="mobile-app-shell grid h-[100dvh] min-h-0 grid-cols-1 grid-rows-[minmax(0,1fr)_4.5rem] overflow-hidden md:grid-cols-[4.25rem_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]"
	>
		<Rail
			view={data.source}
			email={data.account.email}
			addOpen={$reader.add.open}
			unread={$unreadTotal}
			notificationUnread={$notificationFeed.unreadCount}
			signingOut={$reader.signingOut}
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
			{#if $reader.message || $postList.message}
				<p
					class="shrink-0 bg-accent-soft px-4 py-2 text-base text-accent"
					role="status"
				>
					{$reader.message || $postList.message}
				</p>
			{/if}
			<div
				class="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] md:grid-cols-[19rem_minmax(0,1fr)] xl:grid-cols-[21rem_minmax(0,1fr)] 2xl:grid-cols-[23rem_minmax(0,1fr)]"
			>
				<aside
					class={[
						'h-full min-h-0 overflow-hidden bg-canvas md:border-r md:border-line',
						listIsMain && !openingSource
							? 'flex flex-col'
							: 'hidden md:flex md:flex-col',
					]}
					aria-label={m.subscriptions}
				>
					<div class="min-h-0 flex-1">
						<SourceColumn
							feeds={visibleFeeds}
							totalCount={data.feeds.length}
							notificationUnread={$notificationFeed.unreadCount}
							unreadTotal={$unreadTotal}
							newPostsOpen={listView === NEW_POSTS}
							primary={listIsMain}
							kind={data.kind}
							source={listView}
							onSelectKind={(kind) => {
								sourceFilters.set({ kind })
								void reader.selectKind(kind)
							}}
							error={data.error}
							busy={$reader.busy}
							onRetry={reader.retryPosts}
							onAdd={() => reader.setAddOpen(true)}
							emailEnabled={data.emailEnabled}
							onNotify={reader.changeNotify}
							onUnsubscribe={reader.unsubscribe}
						>
							{#snippet toolbar()}
								<ReaderToolbar
									value={$sourceFilters}
									onChange={sourceFilters.set}
									scope="sources"
								/>
							{/snippet}
						</SourceColumn>
					</div>
				</aside>
				<section
					class={[
						'relative h-full min-h-0 overflow-hidden bg-reader',
						listIsMain && !openingSource ? 'hidden md:block' : 'block',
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
					{:else if listView === NEW_POSTS && data.feeds.length === 0 && !data.error}
						<!-- An empty library offers Add in the Subscriptions column beside it. -->
						<EmptyState
							class="grid h-full place-items-center overflow-y-auto"
							title={m.whatWouldYouLikeToCatchUpOn}
							description={m.addASourceToBrowseItsPostsVideosOrEpisodes}
						/>
					{:else}
						<div
							class="grid h-full min-h-0 grid-cols-1 grid-rows-[minmax(0,1fr)]"
						>
							<div class={['h-full min-h-0', data.post && 'hidden']}>
								<PostList
									view={listView}
									onRetry={() => void postList.reload()}
									items={liveItems}
									count={listCounts.count}
									listCount={listCounts.listCount}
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
									onLoadMore={() => void postList.loadMore()}
									{canMarkAll}
									markingAll={$postList.markingAll}
									onMarkAll={() => void postList.markAllRead()}
									heading={data.post ? 'h2' : 'h1'}
									onCollection={reader.toggleCollection}
									onToggle={reader.toggleRead}
									notify={selectedFeed?.notify ?? false}
									notifyEmail={selectedFeed?.notifyEmail ?? false}
									emailEnabled={data.emailEnabled}
									onNotify={(change) =>
										reader.changeNotify(listView, change)}
									onUnsubscribe={() => reader.unsubscribe(listView)}
								>
									{#snippet toolbar()}
										<ReaderToolbar
											value={$filters}
											onChange={filters.set}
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
									{#snippet status()}
										{#if selectedFeed}<RefreshStatus
												feed={selectedFeed}
												now={$reader.now}
												busy={$reader.busy}
												refreshing={isRefreshing($live, listView)}
												onRefresh={reader.refresh}
											/>{/if}{#if selectedFeed || listView === NEW_POSTS}<NewPostsBar
												count={newPostCount}
												busy={$reader.busy || $postList.loading}
												onShow={async () => {
													await postList.reload()
													live.listReloaded()
												}}
											/>{/if}
									{/snippet}
								</PostList>
							</div>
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
											{backHref}
											busy={$reader.busy}
											onCollection={(collection) =>
												reader.toggleCollection(
													selectedPost!.postId,
													collection,
												)}
											onToggle={() => reader.toggleRead(selectedPost!.postId)}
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
							{#key $postList.undo.postIds}
								<UndoToast
									message={m.postsMarkedRead($postList.undo.postIds.length)}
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
	<AddSourceDialog
		state={$reader.add}
		onOpenChange={reader.setAddOpen}
		onLinkInput={reader.setAddLink}
		onPreview={reader.previewSource}
		onEdit={reader.editSourceLink}
		onAdd={reader.subscribeToSource}
	/>
{/if}

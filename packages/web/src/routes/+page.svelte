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
	import { get } from 'svelte/store'
	import type { Attachment } from 'svelte/attachments'
	import {
		createFilters,
		ORGANIZED_SORT,
		showTopicsChange,
		type Filters,
	} from '#lib/reader/filters.ts'
	import { createTopicState } from '#lib/topics/state.ts'
	import { createStructureDialog } from '#lib/topics/structure.ts'
	import { topicShortcuts } from '#lib/topics/shortcuts.ts'
	import {
		columnView,
		shownFeeds,
		subscriptionsUnder,
		type ColumnView,
	} from '#lib/topics/tree.ts'
	import StructureDialog from '#lib/components/topics/structure-dialog.svelte'
	import { createReaderState } from '#lib/reader/state.ts'
	import {
		awaitsOlderPosts,
		olderPostsNotes,
		createPostList,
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
	import { createOnboarding } from '#lib/onboarding/state.ts'
	import UndoToast from '#lib/components/undo-toast.svelte'
	import LoadError from '#lib/components/load-error.svelte'
	import { unreadTotal } from '#lib/reader/unread.ts'
	import {
		applyLiveFeeds,
		applyLiveItems,
		createReaderLive,
		isRefreshing,
		listShowsSources,
		olderPostsLoading,
		pendingPostCount,
	} from '#lib/reader/live.ts'
	import NewPostsBar from '#lib/components/new-posts-bar.svelte'
	import { notificationFeed } from '#lib/notifications/feed.ts'
	import {
		ADD_PARAM,
		readerHref,
		routeKey,
		SUBSCRIPTIONS_VIEW,
		topicIdOf,
		UNREAD_PARAM,
		unreadFromParam,
	} from '#lib/reader/href.ts'
	import {
		primaryButtonClass,
		introFeatureClass,
		quietButtonClass,
		textButtonClass,
	} from '#lib/reader/styles.ts'
	import { sourceHost, sourceKind, sourceTitle } from '#lib/reader/text.ts'
	import type { OpenedPost } from '#lib/api.ts'
	import { readerShortcuts } from '#lib/reader/shortcuts.ts'
	import {
		arrowsFree,
		focusVisibleSearch,
		readerHasFocus,
	} from '#lib/shortcuts/focus.ts'
	import {
		createPlaybackSession,
		keepsPlayback,
		type PlayerControls,
	} from '#lib/reader/playback.ts'
	import { finePointer } from '#lib/shortcuts/pointer.ts'
	import { shortcuts, useShortcuts } from '#lib/shortcuts/state.ts'
	import type { KindFilter } from '#lib/reader/href.ts'
	import type { TopicTree } from '#lib/api.ts'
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
	/** The open Topic's id, when the list is a Topic's. */
	let openTopicId = $derived(topicIdOf(listView))
	/** The reader's Topics: the tree, collapsed rows and every change to them. */
	const topics = createTopicState({
		onChanged: (tree) => onTopicsChanged(tree),
	})
	/** The structure dialog's draft; Save goes through the Topic state. */
	const structure = createStructureDialog({
		save: async (draft) => {
			const saved = await topics.saveStructure(draft)
			if (saved) structure.reset()
			return saved
		},
		close: () => {
			topics.closeStructure()
			structure.reset()
		},
	})
	const trackTopics: Attachment = () => {
		if (topics.open(data.account?.id ?? null)) structure.reset()
		topics.load(data.topics)
	}
	const releaseTopics: Attachment = () => () => {
		topics.open(null)
		structure.reset()
	}
	function openStructure(topicId: string | null) {
		// A draft of a tree that failed to load would misplace every Subscription.
		if (data.topicsError) return
		topics.openStructure(topicId)
		structure.start(get(topics).tree, data.feeds, topicId)
	}
	/** Column actions; Edit structure… and Organize… also start the dialog's draft. */
	const topicActions = {
		toggle: topics.toggle,
		startCreate: topics.startCreate,
		startRename: topics.startRename,
		submitName: topics.submitName,
		cancelEdit: topics.cancelEdit,
		moveTopic: topics.moveTopic,
		moveSubscription: topics.moveSubscription,
		requestDelete: topics.requestDelete,
		cancelDelete: topics.cancelDelete,
		confirmDelete: topics.confirmDelete,
		openStructure,
	}
	/** A Topic change can alter the open Topic's list, or delete that Topic. */
	function onTopicsChanged(tree: TopicTree) {
		const topicId = openTopicId
		if (!topicId) return
		if (!tree.topics.some((topic) => topic.id === topicId)) {
			void goto(readerHref({ kind: data.kind }))
			return
		}
		void postList.reload()
	}
	/** A new reader's way to their first Post. */
	const onboarding = createOnboarding()
	const trackOnboarding: Attachment = () => {
		if (!accountId) return
		onboarding.open(accountId)
		// Subscriptions that failed to load are not gone.
		if (!data.error)
			onboarding.library(
				data.feeds.map((feed) => feed.rssLink),
				data.feedsAskedAt,
			)
	}
	const reader = createReaderState(() => data, {
		navigate: goto,
		reload,
		onSubscribed: (rssLink) =>
			onboarding.subscribed(rssLink, {
				// Subscriptions that failed to load are not an empty library.
				libraryWasEmpty: data.feeds.length === 0 && !data.error,
			}),
		onUserPost: (postId, change) => {
			postList.patch(postId, change)
			if ('read' in change) postList.touch(postId)
		},
		onUnsubscribed: (rssLink) => {
			if (
				listView === NEW_POSTS ||
				(openTopicId &&
					subscriptionsUnder(get(topics).tree, openTopicId).includes(rssLink))
			)
				void postList.reload()
		},
		// Without the event stream nothing else says what the refresh found, so
		// the New-Posts bar would wait for the next poll.
		onRefreshed: () => void live.refetch(),
	})
	/** The open video or podcast: saves where the reader is and takes the player keys. */
	const playback = createPlaybackSession({
		onSaved: (postId, { finished, playback: position }) => {
			if (!finished) return postList.patch(postId, { playback: position })
			postList.finished(postId, position)
			void unreadTotal.refresh()
		},
	})
	/** The player's API answered, so the reader shows the player keys. */
	let playerKeys = $state(false)
	function attachPlayer(controls: PlayerControls, postId: string) {
		const release = playback.attach(controls, postId)
		if (!release) return () => {}
		playerKeys = true
		return () => {
			release()
			playerKeys = false
		}
	}
	/** Saves the position when the page is hidden or closed, and takes the player keys. */
	const trackPlayback: Attachment = () => {
		const flush = () => {
			if (document.visibilityState === 'hidden') playback.flush()
		}
		const stopKeys = useShortcuts(
			playback.shortcuts({ readerHasFocus, arrowsFree }),
		)
		window.addEventListener('pagehide', playback.flush)
		document.addEventListener('visibilitychange', flush)
		return () => {
			stopKeys()
			window.removeEventListener('pagehide', playback.flush)
			document.removeEventListener('visibilitychange', flush)
		}
	}
	/** Live counts, refresh status, new Posts and read/Favorite/Later sync. */
	/** Loads the open list again when it can show Posts of these Sources. */
	function reloadListShowing(rssLinks: string[]) {
		if (listShowsSources(listView, scopeFeeds(data.feeds), data.kind, rssLinks))
			void postList.reload()
	}
	const live = createReaderLive({
		context: () => ({
			account: data.account,
			source: listView,
			items: get(postList).items,
			feeds: scopeFeeds(data.feeds),
			kind: data.kind,
			request: postList.request,
		}),
		onBulkRead: reloadListShowing,
		// A page of older Posts was stored: a list showing that Source continues.
		onOlderPosts: (rssLinks, finished) => {
			if (
				listShowsSources(listView, scopeFeeds(data.feeds), data.kind, rssLinks)
			)
				void postList.olderPostsArrived(finished)
		},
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
		pendingPostCount(
			$live,
			listView,
			$postList.items,
			scopeFeeds(data.feeds),
			data.kind,
		),
	)
	const filters = createFilters()
	const sourceFilters = createFilters()
	/** Shows the open view's list with its saved filters and the Kind tab. */
	async function showList() {
		const account = data.account
		if (!account || data.itemsError) return
		const view = listView
		await postList.show({
			userId: account.id,
			view,
			filters: get(filters),
			kind: data.kind,
		})
		// Podcast artwork for a Source whose Posts have none, once per view.
		if (view !== listView || artworkView === view) return
		artworkView = view
		void reader.loadArtwork(view, selectedFeed?.kind, get(postList).items)
	}
	let artworkView: string | null = null
	/** Opening and leaving Posts: an article becomes read on leave, and a read Post leaves New posts. */
	let openedId = ''
	function followOpenedPost() {
		const opened = data.openedPost
		const id = data.post && opened ? opened.postId : ''
		if (id === openedId) return
		const left = openedId
		openedId = id
		if (left) void postList.leave(get(live).userPosts[left]?.read)
		if (opened && id && data.account) {
			postList.open(opened)
			onboarding.openedPost(opened.rssLink)
			// Only videos and podcasts keep a position (not a video linked from an article).
			if (keepsPlayback(opened.kind)) playback.open(id, data.account.id)
			else playback.leave()
		} else playback.leave()
	}
	afterNavigate(() => {
		live.loaded()
		if (data.account) {
			onboarding.open(data.account.id)
			sourceFilters.open(data.account.id, 'sources')
			if (
				data.kind !== $sourceFilters.kind &&
				!page.url.searchParams.has('kind')
			)
				void reader.selectKind($sourceFilters.kind)
			filters.open(data.account.id, listView === NEW_POSTS ? 'new' : listView, {
				unread: unreadFromParam(page.url.searchParams.get(UNREAD_PARAM)),
			})
			void showList()
			// The rail's Add on pages outside the reader arrives here with `?add=1`.
			if (page.url.searchParams.has(ADD_PARAM)) {
				const url = new URL(page.url.href)
				url.searchParams.delete(ADD_PARAM)
				replaceState(url, page.state)
				reader.setAddOpen(true)
			}
		}
		followOpenedPost()
		// Opening a Post reads its single-Post Notification, every time.
		if (data.account && data.openedPost)
			void notificationFeed.openedPost(data.openedPost.postId)
	})
	/** A filter, sort or search change asks for the list again. */
	function changeFilters(patch: Partial<Filters>) {
		filters.set(patch)
		void showList()
	}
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
	/** A Topic's list covers the Subscriptions under it; any other list, all of them. */
	function scopeFeeds<T extends { rssLink: string }>(feeds: T[]): T[] {
		const topicId = openTopicId
		if (!topicId) return feeds
		const under = new Set(subscriptionsUnder(get(topics).tree, topicId))
		return feeds.filter((feed) => under.has(feed.rssLink))
	}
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
	onDestroy(() => {
		playback.leave()
		reader.dispose()
		postList.dispose()
	})
	const selectKind = (kind: string) => {
		sourceFilters.set({ kind })
		void reader.selectKind(kind)
	}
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
					openStructure,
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
			if (listed.playback) merged.playback = listed.playback
			return merged
		}
		return applyLiveItems([merged], $live)[0] ?? merged
	})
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
		{@attach readerKeys}
		{@attach trackPlayback}
		{@attach trackTopics}
		{@attach trackOnboarding}
		{@attach releaseTopics}
		class="app-shell mobile-app-shell"
	>
		<Rail
			view={data.source}
			email={data.account.email}
			addOpen={$reader.add.open}
			unread={$unreadTotal}
			notificationUnread={$notificationFeed.unreadCount}
			signingOut={$reader.signingOut}
			shortcutsAvailable={$finePointer}
			onShortcuts={() => shortcuts.setListOpen(true)}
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
							{topicActions}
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
							emailEnabled={data.emailEnabled}
							onNotify={reader.changeNotify}
							onUnsubscribe={reader.unsubscribe}
						>
							{#snippet toolbar()}
								<ReaderToolbar
									value={$sourceFilters}
									onChange={sourceFilters.set}
									scope="sources"
									onOrganize={() => openStructure(null)}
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
							title={m.whatWouldYouLikeToCatchUpOn}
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
									onRetry={() => void postList.reload()}
									items={liveItems}
									count={summary.count}
									listCount={summary.listCount}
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
									emailEnabled={data.emailEnabled}
									onNotify={(change) => reader.changeNotify(listView, change)}
									onUnsubscribe={() => reader.unsubscribe(listView)}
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
											onChange={changeFilters}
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
												onShow={async () => {
													await postList.reload()
													live.listReloaded()
												}}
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
												selectedPost.playback,
											)}
											{playerKeys}
											onPlayerReport={playback.report}
											onPlayerControls={attachPlayer}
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
		onAdd={reader.subscribeToSource}
	/>
{/if}

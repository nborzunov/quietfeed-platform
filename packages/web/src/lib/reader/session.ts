import { get } from 'svelte/store'
import type {
	Account,
	OpenedPost,
	PostSummary,
	TimelineFeed,
	TopicTree,
} from '../api.ts'
import { notificationFeed } from '../notifications/feed.ts'
import { createOnboarding } from '../onboarding/state.ts'
import type { Realtime } from '../realtime/state.ts'
import { createTopicState } from '../topics/state.ts'
import { muting, type Muting } from '../muting/state.ts'
import { createStructureDialog } from '../topics/structure.ts'
import { subscriptionsUnder } from '../topics/tree.ts'
import { createFilters, type Filters } from './filters.ts'
import { createFullArticle } from './full-article.ts'
import {
	ADD_PARAM,
	readerHref,
	SUBSCRIPTIONS_VIEW,
	topicIdOf,
	UNREAD_PARAM,
	unreadFromParam,
	type KindFilter,
} from './href.ts'
import {
	applyLiveItems,
	createReaderLive,
	listShowsSources,
	type ReaderLive,
} from './live.ts'
import { createPlaybackSession, keepsPlayback } from './playback.ts'
import { createPostList, NEW_POSTS, type PostList } from './post-list.ts'
import { createReaderState } from './state.ts'
import { unreadTotal } from './unread.ts'

/** What the reader page loaded for the current address. */
export type ReaderPage = {
	account: Account | null
	kind: KindFilter
	source: string
	post: string
	feeds: TimelineFeed[]
	/** When `feeds` was asked for, on this browser's clock. */
	feedsAskedAt: number
	topics: TopicTree
	topicsError: string | null
	error: string | null
	itemsError: string | null
	openedPost: OpenedPost | null
}

/** What the session needs from outside: navigation, and the live stream in tests. */
type Seams = {
	navigate: (href: string, options?: { reset: boolean }) => Promise<void>
	/** Loads the page's data again. */
	reloadPage: () => Promise<void>
	/** Changes the address without navigating. */
	replaceUrl: (url: URL) => void
	realtime?: Pick<Realtime, 'on' | 'onRefetch'>
	muting?: Pick<Muting, 'onChanged'>
}

/** The reader's address, as SvelteKit's read-only `page.url` gives it. */
type Address = {
	href: string
	searchParams: Pick<URLSearchParams, 'get' | 'has'>
}

/** The Post list a page shows; the mobile Subscriptions list keeps New posts beside it. */
export function listViewOf(source: string): string {
	return source === SUBSCRIPTIONS_VIEW ? NEW_POSTS : source
}

/**
 * The open Post with the list's and other tabs' latest read, Favorite and
 * Later; null when the page has no such Post.
 */
export function latestOpenedPost(
	page: Pick<ReaderPage, 'openedPost' | 'post'>,
	/** The list's Posts with live state. */
	items: PostSummary[],
	live: ReaderLive,
): OpenedPost | null {
	const opened = page.openedPost
	if (!opened || opened.postId !== page.post) return null
	const listed = items.find((item) => item.postId === opened.postId)
	const merged: OpenedPost = { ...opened }
	if (listed) {
		merged.read = listed.read
		// A muted Post is read: marking it unread unmutes it.
		if (!listed.read) delete merged.muted
		if (listed.favoriteAt) merged.favoriteAt = listed.favoriteAt
		else delete merged.favoriteAt
		if (listed.laterAt) merged.laterAt = listed.laterAt
		else delete merged.laterAt
		if (listed.playback) merged.playback = listed.playback
		return merged
	}
	return applyLiveItems([merged], live)[0] ?? merged
}

type ReaderState = ReturnType<typeof createReaderState>

/**
 * The open reader: its state modules and every rule between them ("when this
 * changes, that loads again"). The page renders the stores, passes the
 * reader's actions on and reports its lifecycle: `connect` while signed in,
 * `received` for new page data, `arrived` after each navigation, `release`
 * when the signed-in reader closes and `dispose` when the page does. What only
 * the rules may call (a list's `patch`, `leave`, …) is left out of the types.
 */
export function createReaderSession(page: () => ReaderPage, seams: Seams) {
	const listView = () => listViewOf(page().source)
	/** The open Topic's id, when the list is a Topic's. */
	const openTopicId = () => topicIdOf(listView())

	/** A Topic's list covers the Subscriptions under it; any other list, all of them. */
	function scopeFeeds<T extends { rssLink: string }>(feeds: T[]): T[] {
		const topicId = openTopicId()
		if (!topicId) return feeds
		const under = new Set(subscriptionsUnder(get(topics).tree, topicId))
		return feeds.filter((feed) => under.has(feed.rssLink))
	}
	/** The open list can show Posts of these Sources. */
	const listShows = (rssLinks: string[]) =>
		listShowsSources(
			listView(),
			scopeFeeds(page().feeds),
			page().kind,
			rssLinks,
		)

	const reload = async () => {
		await seams.reloadPage()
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
	/** The reader's Topics: the tree, collapsed rows and every change to them. */
	const topics = createTopicState({ onChanged: followTopicChange })
	/** A Topic change can alter the open Topic's list, or delete that Topic. */
	function followTopicChange(tree: TopicTree) {
		const topicId = openTopicId()
		if (!topicId) return
		if (!tree.topics.some((topic) => topic.id === topicId)) {
			void seams.navigate(readerHref({ kind: page().kind }))
			return
		}
		void postList.reload()
	}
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
	function openStructure(topicId: string | null) {
		// A draft of a tree that failed to load would misplace every Subscription.
		if (page().topicsError) return
		topics.openStructure(topicId)
		structure.start(get(topics).tree, page().feeds, topicId)
	}
	/** A new reader's way to their first Post. */
	const onboarding = createOnboarding()
	const reader = createReaderState(page, {
		navigate: seams.navigate,
		reload,
		onSubscribed: (rssLink) =>
			onboarding.subscribed(rssLink, {
				// Subscriptions that failed to load are not an empty library.
				libraryWasEmpty: page().feeds.length === 0 && !page().error,
			}),
		onUserPost: (postId, change) => {
			postList.patch(postId, change)
			if ('read' in change) postList.touch(postId)
		},
		onUnsubscribed: (rssLink) => {
			const topicId = openTopicId()
			if (
				listView() === NEW_POSTS ||
				(topicId &&
					subscriptionsUnder(get(topics).tree, topicId).includes(rssLink))
			)
				void postList.reload()
		},
		// Without the event stream nothing else says what the refresh found, so
		// the New-Posts bar would wait for the next poll.
		onRefreshed: () => void live.refetch(),
	})
	/** The open video or podcast: saves where the reader is and takes the player keys. */
	const playback = createPlaybackSession({
		onSaved: (postId, { finished, playback: position }, userId) => {
			if (userId !== page().account?.id) return
			if (!finished) return postList.patch(postId, { playback: position })
			postList.finished(postId, position)
			void unreadTotal.refresh()
		},
	})
	/** The open Post's full article, when its feed sends only summaries. */
	const fullArticle = createFullArticle()
	/** Live counts, refresh status, new Posts and read/Favorite/Later sync. */
	const live = createReaderLive({
		context: () => ({
			account: page().account,
			source: listView(),
			items: get(postList).items,
			feeds: scopeFeeds(page().feeds),
			kind: page().kind,
			request: postList.request,
		}),
		realtime: seams.realtime,
		onBulkRead: (rssLinks) => {
			if (listShows(rssLinks)) void postList.reload()
		},
		// A page of older Posts was stored: a list showing that Source continues.
		onOlderPosts: (rssLinks, finished) => {
			if (listShows(rssLinks)) void postList.olderPostsArrived(finished)
		},
	})
	/** The open Post list's filters, and the Subscriptions column's. */
	const filters = createFilters()
	const sourceFilters = createFilters()

	let artworkView: string | null = null
	/** Shows the open view's list with its saved filters and the Kind tab. */
	async function showList() {
		const { account, itemsError, kind } = page()
		if (!account || itemsError) return
		const view = listView()
		await postList.show({
			userId: account.id,
			view,
			filters: get(filters),
			kind,
		})
		// Podcast artwork for a Source whose Posts have none, once per view.
		if (view !== listView() || artworkView === view) return
		artworkView = view
		const feed = page().feeds.find((entry) => entry.rssLink === view)
		void reader.loadArtwork(view, feed?.kind, get(postList).items)
	}

	/** Opening and leaving Posts: an article becomes read on leave, and a read Post leaves New posts. */
	let openedId = ''
	function followOpenedPost() {
		const { account, openedPost: opened, post } = page()
		const id = post && opened ? opened.postId : ''
		if (id === openedId) return
		const left = openedId
		openedId = id
		// Another tab may have read it meanwhile; only the live state knows.
		if (left) void postList.leave(get(live).userPosts[left]?.read)
		if (opened && id && account) {
			postList.open(opened)
			onboarding.openedPost(opened.rssLink)
			fullArticle.open(opened, account.id)
			// Only videos and podcasts keep a position (not a video linked from an article).
			if (keepsPlayback(opened.kind)) playback.open(id, account.id)
			else playback.leave()
		} else {
			fullArticle.leave()
			playback.leave()
		}
	}

	/** Everything the page may do with each module; the rest belongs to the rules above. */
	const views: {
		reader: Omit<ReaderState, 'selectKind' | 'loadArtwork' | 'dispose'>
		postList: Pick<
			PostList,
			| 'subscribe'
			| 'reload'
			| 'loadMore'
			| 'reachEnd'
			| 'markAllRead'
			| 'undo'
			| 'dismissUndo'
			| 'pauseUndo'
			| 'resumeUndo'
		>
		playback: Omit<typeof playback, 'open' | 'leave'>
		fullArticle: Pick<typeof fullArticle, 'subscribe'>
		live: Pick<typeof live, 'subscribe'>
		filters: Pick<typeof filters, 'subscribe'>
		sourceFilters: Pick<typeof sourceFilters, 'subscribe' | 'set'>
		onboarding: Pick<typeof onboarding, 'subscribe'>
		/** Opening the structure dialog also starts its draft. */
		topics: Omit<typeof topics, 'open' | 'load'>
	} = {
		reader,
		postList,
		playback,
		fullArticle,
		live,
		filters,
		sourceFilters,
		onboarding,
		topics: { ...topics, openStructure },
	}

	return {
		...views,
		structure,
		scopeFeeds,
		/** A filter, sort or search change asks for the list again. */
		changeFilters(patch: Partial<Filters>) {
			filters.set(patch)
			void showList()
		},
		/** A Kind tab: remembered, and opened. */
		selectKind(kind: string) {
			sourceFilters.set({ kind })
			void reader.selectKind(kind)
		},
		/** The New-Posts bar: loads the list again, and empties the bar. */
		async showNewPosts() {
			await postList.reload()
			live.listReloaded()
		},
		/** Signed in: keeps the badge and the reader live until the returned function is called. */
		connect(userId: string): () => void {
			unreadTotal.start(userId)
			const stopLive = live.start()
			// A rule or Hide Shorts changed which Posts the open list holds.
			const stopMuting = (seams.muting ?? muting).onChanged(() => {
				void postList.reload()
				return reload()
			})
			return () => {
				stopMuting()
				stopLive()
				unreadTotal.stop()
			}
		},
		/** The page has new data (a navigation or a reload). */
		received() {
			const { account, topics: tree, error, feeds, feedsAskedAt } = page()
			if (topics.open(account?.id ?? null)) structure.reset()
			topics.load(tree)
			if (!account) return
			onboarding.open(account.id)
			// Subscriptions that failed to load are not gone.
			if (!error)
				onboarding.library(
					feeds.map((feed) => feed.rssLink),
					feedsAskedAt,
				)
		},
		/** A navigation to the reader finished. */
		arrived(url: Address) {
			const { account, kind, openedPost } = page()
			if (account) {
				onboarding.open(account.id)
				sourceFilters.open(account.id, 'sources')
				const savedKind = get(sourceFilters).kind
				if (kind !== savedKind && !url.searchParams.has('kind'))
					void reader.selectKind(savedKind)
				const view = listView()
				filters.open(account.id, view === NEW_POSTS ? 'new' : view, {
					unread: unreadFromParam(url.searchParams.get(UNREAD_PARAM)),
				})
				void showList()
				// The rail's Add on pages outside the reader arrives here with `?add=1`.
				if (url.searchParams.has(ADD_PARAM)) {
					const next = new URL(url.href)
					next.searchParams.delete(ADD_PARAM)
					seams.replaceUrl(next)
					reader.setAddOpen(true)
				}
			}
			followOpenedPost()
			// Only now: leaving a Post looks up its live read state.
			live.loaded()
			// Opening a Post reads its single-Post Notification, every time.
			if (account && openedPost)
				void notificationFeed.openedPost(openedPost.postId)
		},
		/** The signed-in reader closed (signed out): no account's Topics stay. */
		release() {
			topics.open(null)
			structure.reset()
		},
		/** The page closed: the open video's position is saved, later answers are dropped. */
		dispose() {
			playback.leave()
			fullArticle.leave()
			reader.dispose()
			postList.dispose()
		},
	}
}

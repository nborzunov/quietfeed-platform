import { writable } from 'svelte/store'
import * as api from '../api.ts'
import type {
	OlderPostsState,
	PostListOrder,
	PostListQuery,
	PostPage,
	PostSummary,
	TimelineFeed,
} from '../api.ts'
import { sharedRealtime, type Realtime } from '../realtime/state.ts'
import { topicIdOf, type KindFilter } from './href.ts'
import { NEW_POSTS } from './post-list.ts'
import { sourceKind } from './text.ts'
import { unreadTotal } from './unread.ts'

/**
 * A Post's personal state as last pushed (or polled) since the page loaded.
 * A missing field is unchanged; null means the mark was removed.
 */
export type LiveUserPost = {
	/** The Post's Source, so a bulk change in it can drop the read override. */
	rssLink?: string
	read?: boolean
	favoriteAt?: string | null
	laterAt?: string | null
}

/** A Source's refresh as last pushed: running, or finished with its new state. */
export type LiveRefresh = {
	status: 'refreshing' | 'succeeded' | 'failed'
	refresh?: TimelineFeed['refresh']
	lastFetchAt?: string
}

/**
 * Changes that arrived after the reader's data loaded. The page keeps rendering
 * its loaded data with these laid over it; nothing is inserted into a list.
 */
export type ReaderLive = {
	/** Unread Posts per Source (rssLink). */
	unread: Record<string, number>
	refresh: Record<string, LiveRefresh>
	/** Keyed by Post id (unique across Sources). */
	userPosts: Record<string, LiveUserPost>
	/** New Post ids per Source, shown as the "N new Posts" bar until loaded. */
	discovered: Record<string, string[]>
	/** Where loading each Source's older Posts stands, as last pushed. */
	olderPosts: Record<string, OlderPostsState>
}

export const emptyLive = (): ReaderLive => ({
	unread: {},
	refresh: {},
	userPosts: {},
	discovered: {},
	olderPosts: {},
})

/** Loading older Posts kept failing, whether or not the app still retries. */
function stoppedLoading(state: OlderPostsState | undefined): boolean {
	return state === 'failed' || state === 'unreachable'
}

/** The Subscription list with pushed unread counts and refresh outcomes. */
export function applyLiveFeeds(
	feeds: TimelineFeed[],
	live: ReaderLive,
): TimelineFeed[] {
	return feeds.map((feed) => {
		const unread = live.unread[feed.rssLink]
		const refresh = live.refresh[feed.rssLink]
		const olderPosts = live.olderPosts[feed.rssLink]
		if (
			unread === undefined &&
			olderPosts === undefined &&
			(!refresh || refresh.status === 'refreshing')
		)
			return feed
		return {
			...feed,
			...(unread !== undefined ? { unreadCount: unread } : {}),
			...(olderPosts !== undefined ? { olderPosts } : {}),
			...(refresh && refresh.status !== 'refreshing'
				? {
						refresh: refresh.refresh,
						...(refresh.lastFetchAt
							? { lastFetchAt: refresh.lastFetchAt }
							: {}),
					}
				: {}),
		}
	})
}

/** Posts with read, Favorite and Later as last changed in any tab or device. */
export function applyLiveItems<T extends PostSummary>(
	items: T[],
	live: ReaderLive,
): T[] {
	return items.map((item) => {
		const state = live.userPosts[item.postId]
		if (!state) return item
		const next = { ...item }
		if (state.read !== undefined) next.read = state.read
		// A muted Post is read: marking it unread unmutes it.
		if (state.read === false) delete next.muted
		for (const key of ['favoriteAt', 'laterAt'] as const) {
			const value = state[key]
			if (value === null) delete next[key]
			else if (value !== undefined) next[key] = value
		}
		return next
	})
}

/** The Sources whose new Posts a view shows: one Subscription, or (New posts) every one of the Kind tab. */
function viewLinks(
	view: string,
	feeds: TimelineFeed[],
	kind: KindFilter,
): string[] {
	if (view === 'favorite' || view === 'later') return []
	// A Topic's caller passes only the Subscriptions under it.
	if (view !== NEW_POSTS && topicIdOf(view) === null) return [view]
	return feeds
		.filter((feed) => kind === 'all' || sourceKind(feed.kind) === kind)
		.map((feed) => feed.rssLink)
}

/** A change in these Sources can alter the open list (collections hold any Source). */
export function listShowsSources(
	view: string,
	feeds: TimelineFeed[],
	kind: KindFilter,
	rssLinks: string[],
): boolean {
	if (view === 'favorite' || view === 'later') return true
	const shown = new Set(viewLinks(view, feeds, kind))
	return rssLinks.some((link) => shown.has(link))
}

/** New Posts of the open list that it does not show yet. */
export function pendingPostCount(
	live: ReaderLive,
	view: string,
	items: PostSummary[],
	feeds: TimelineFeed[] = [],
	kind: KindFilter = 'all',
): number {
	const shown = new Set(items.map((item) => item.postId))
	const pending = new Set(
		viewLinks(view, feeds, kind).flatMap((link) => live.discovered[link] ?? []),
	)
	return [...pending].filter((id) => !shown.has(id)).length
}

/**
 * A refresh is running, or the Source's older Posts are still loading: both
 * show as the same refreshing state, with no separate label.
 */
export function isRefreshing(
	live: ReaderLive,
	rssLink: string,
	feed?: Pick<TimelineFeed, 'olderPosts'> | null,
): boolean {
	if (live.refresh[rssLink]?.status === 'refreshing') return true
	return olderPostsLoading(live, rssLink, feed)
}

/** The Source is still loading its older Posts, as last pushed or as `GET /feed` said. */
export function olderPostsLoading(
	live: ReaderLive,
	rssLink: string,
	feed?: Pick<TimelineFeed, 'olderPosts'> | null,
): boolean {
	return (live.olderPosts[rssLink] ?? feed?.olderPosts) === 'loading'
}

type Context = {
	account: { id: string } | null
	/** The open Post list's view key (`NEW_POSTS`, a collection or a Source link). */
	source: string
	/** The Posts the list shows. */
	items: PostSummary[]
	feeds: TimelineFeed[]
	kind: KindFilter
	/** The open list's request, for polling its first page. */
	request: () => {
		userId: string
		query: PostListQuery
		order: PostListOrder
	} | null
}

type Options = {
	context: () => Context
	realtime?: Pick<Realtime, 'on' | 'onRefetch'>
	unread?: Pick<typeof unreadTotal, 'set' | 'refresh'>
	fetchTimeline?: (userId: string) => Promise<TimelineFeed[]>
	/** Many Posts' read state changed in these Sources: the open list should load again. */
	onBulkRead?: (rssLinks: string[]) => void
	/**
	 * A page of a Source's older Posts was stored, or (`finished`) the load
	 * ended: a list showing it continues.
	 */
	onOlderPosts?: (rssLinks: string[], finished: boolean) => void
	fetchPage?: (
		userId: string,
		query: PostListQuery,
		order: PostListOrder,
	) => Promise<PostPage>
}

/**
 * Live reader state: listens to the shared stream for unread counts, Source
 * refreshes (anyone's), new Posts and read/Favorite/Later changes, and keeps
 * them as a `ReaderLive` overlay. While the stream is down, `onRefetch` polls
 * the same REST endpoints and fills the same overlay, so both paths converge.
 */
export function createReaderLive(options: Options) {
	const realtime = options.realtime ?? sharedRealtime()
	const unread = options.unread ?? unreadTotal
	const fetchTimeline =
		options.fetchTimeline ?? ((userId) => api.getTimeline(userId))
	const fetchPage =
		options.fetchPage ??
		((userId, query, order) => api.listPosts(userId, query, { order }))
	const state = writable<ReaderLive>(emptyLive())
	/**
	 * Bumped when the page data or the list reloads and when listening stops
	 * (sign-out or another account), so a REST refetch that started before any
	 * of them is dropped instead of laying older state, or another account's,
	 * over the fresh data.
	 */
	let version = 0
	/**
	 * When a live event last changed each key, on a counter. A refetch keeps the
	 * rest of its answer but skips the keys a live event changed after it began.
	 */
	let tick = 0
	const changedAt = {
		unread: new Map<string, number>(),
		refresh: new Map<string, number>(),
		post: new Map<string, number>(),
		sourceReads: new Map<string, number>(),
	}
	function touch(keys: Map<string, number>, key: string) {
		keys.set(key, ++tick)
	}
	function forget() {
		for (const keys of Object.values(changedAt)) keys.clear()
	}

	function patch(change: (live: ReaderLive) => ReaderLive) {
		state.update(change)
	}

	function rememberUserPosts(posts: PostSummary[]) {
		patch((live) => {
			const userPosts = { ...live.userPosts }
			for (const post of posts)
				userPosts[post.postId] = {
					rssLink: post.rssLink,
					read: post.read,
					favoriteAt: post.favoriteAt ?? null,
					laterAt: post.laterAt ?? null,
				}
			return { ...live, userPosts }
		})
	}

	function discover(rssLink: string, postIds: string[]) {
		patch((live) => {
			const known = live.discovered[rssLink] ?? []
			const next = [...new Set([...known, ...postIds])]
			return { ...live, discovered: { ...live.discovered, [rssLink]: next } }
		})
	}

	/** The polling fallback: the same overlay, filled from REST (the list's first page). */
	async function refetch() {
		const { account, source, items, request, feeds: known } = options.context()
		if (!account) return
		const mine = version
		const since = tick
		const newer = (keys: Map<string, number>, key: string) =>
			(keys.get(key) ?? 0) > since
		void unread.refresh()
		const listed = request()
		const [feeds, page] = await Promise.all([
			fetchTimeline(account.id).catch(() => null),
			listed
				? fetchPage(listed.userId, listed.query, listed.order).catch(() => null)
				: null,
		])
		if (mine !== version) return
		const posts = page?.posts
		/** Loads still running (pages may have arrived) and loads that ended since. */
		const older = { loading: [] as string[], ended: [] as string[] }
		if (feeds)
			patch((live) => {
				const counts = { ...live.unread }
				const refresh = { ...live.refresh }
				const olderPosts = { ...live.olderPosts }
				for (const feed of feeds) {
					if (!newer(changedAt.unread, feed.rssLink))
						counts[feed.rssLink] = feed.unreadCount
					const was =
						live.olderPosts[feed.rssLink] ??
						known.find((entry) => entry.rssLink === feed.rssLink)?.olderPosts
					if (feed.olderPosts === 'loading') older.loading.push(feed.rssLink)
					else if (
						feed.olderPosts &&
						// It ended since: still loading, or a failed load whose
						// daily retry stored its pages between two polls.
						(was === 'loading' ||
							(stoppedLoading(was) && !stoppedLoading(feed.olderPosts)))
					)
						older.ended.push(feed.rssLink)
					if (feed.olderPosts) olderPosts[feed.rssLink] = feed.olderPosts
					if (!newer(changedAt.refresh, feed.rssLink))
						refresh[feed.rssLink] = {
							status: feed.refresh?.error ? 'failed' : 'succeeded',
							refresh: feed.refresh,
							lastFetchAt: feed.lastFetchAt,
						}
				}
				return { ...live, unread: counts, refresh, olderPosts }
			})
		// Without the event stream, each poll may bring pages of older Posts.
		if (older.loading.length > 0) options.onOlderPosts?.(older.loading, false)
		if (older.ended.length > 0) options.onOlderPosts?.(older.ended, true)
		if (posts) {
			const shown = new Set(items.map((item) => item.postId))
			rememberUserPosts(
				posts.filter(
					(post) =>
						shown.has(post.postId) &&
						!newer(changedAt.post, post.postId) &&
						!newer(changedAt.sourceReads, post.rssLink),
				),
			)
			const fresh = posts.filter((post) => !shown.has(post.postId))
			if (source !== 'favorite' && source !== 'later')
				for (const post of fresh) discover(post.rssLink, [post.postId])
		}
	}

	return {
		subscribe: state.subscribe,
		/** Starts listening; returns the stop function. */
		start(): () => void {
			const offs = [
				realtime.on('unread.changed', (event) => {
					if (event.kind !== 'posts') return
					for (const entry of event.sources)
						touch(changedAt.unread, entry.rssLink)
					unread.set(event.unreadTotal)
					patch((live) => {
						const counts = { ...live.unread }
						for (const entry of event.sources)
							counts[entry.rssLink] = entry.unreadCount
						return { ...live, unread: counts }
					})
				}),
				realtime.on('source.refreshState', (event) => {
					touch(changedAt.refresh, event.rssLink)
					patch((live) => ({
						...live,
						refresh: {
							...live.refresh,
							[event.rssLink]: {
								status: event.status,
								refresh: event.refresh,
								lastFetchAt: event.lastFetchAt,
							},
						},
					}))
				}),
				realtime.on('source.olderPosts', (event) => {
					patch((live) => ({
						...live,
						olderPosts: { ...live.olderPosts, [event.rssLink]: event.state },
					}))
					options.onOlderPosts?.([event.rssLink], event.state !== 'loading')
				}),
				realtime.on('posts.discovered', (event) => {
					discover(event.rssLink, event.postIds)
				}),
				// Many Posts changed at once (Mark all as read or its Undo, maybe in another tab).
				realtime.on('userPosts.readChanged', (event) => {
					for (const rssLink of event.rssLinks)
						touch(changedAt.sourceReads, rssLink)
					// Earlier read overrides in these Sources would hide the change.
					const changed = new Set(event.rssLinks)
					patch((live) => ({
						...live,
						userPosts: Object.fromEntries(
							Object.entries(live.userPosts).map(([postId, state]) => {
								if (!state.rssLink || !changed.has(state.rssLink))
									return [postId, state]
								const { read: _read, ...marks } = state
								return [postId, marks]
							}),
						),
					}))
					options.onBulkRead?.(event.rssLinks)
				}),
				realtime.on('userPost.changed', (event) => {
					touch(changedAt.post, event.postId)
					patch((live) => ({
						...live,
						userPosts: {
							...live.userPosts,
							[event.postId]: {
								rssLink: event.rssLink,
								read: event.read,
								favoriteAt: event.favoriteAt,
								laterAt: event.laterAt,
							},
						},
					}))
				}),
				realtime.onRefetch(refetch),
			]
			return () => {
				for (const off of offs) off()
				version += 1
				forget()
				state.set(emptyLive())
			}
		},
		/**
		 * The page data reloaded: it now holds the server's state, so drop the
		 * overlay except running refreshes and new Posts the list still lacks.
		 */
		loaded() {
			const { items } = options.context()
			const shown = new Set(items.map((item) => item.postId))
			version += 1
			patch((live) => ({
				unread: {},
				userPosts: {},
				olderPosts: {},
				refresh: Object.fromEntries(
					Object.entries(live.refresh).filter(
						([, entry]) => entry.status === 'refreshing',
					),
				),
				discovered: Object.fromEntries(
					Object.entries(live.discovered)
						.map(
							([rssLink, ids]) =>
								[rssLink, ids.filter((id) => !shown.has(id))] as const,
						)
						.filter(([, ids]) => ids.length > 0),
				),
			}))
		},
		/** The open list loaded its first page again: it shows what was new, so the bar empties. */
		listReloaded() {
			version += 1
			const { source, feeds, kind } = options.context()
			const links = new Set(viewLinks(source, feeds, kind))
			patch((live) => ({
				...live,
				discovered: Object.fromEntries(
					Object.entries(live.discovered).filter(([link]) => !links.has(link)),
				),
			}))
		},
		refetch,
	}
}

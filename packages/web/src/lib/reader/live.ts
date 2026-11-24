import { writable } from 'svelte/store'
import * as api from '../api.ts'
import type { FeedItem, TimelineFeed } from '../api.ts'
import { sharedRealtime, type Realtime } from '../realtime/state.ts'
import { unreadTotal } from './unread.ts'

/** A Post's personal state as last pushed (or polled) since the page loaded. */
export type LiveUserPost = {
	read: boolean
	favoriteAt?: string
	laterAt?: string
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
	/** Keyed by `userPostKey`. */
	userPosts: Record<string, LiveUserPost>
	/** New Post ids per Source, shown as the "N new Posts" bar until loaded. */
	discovered: Record<string, string[]>
}

export const emptyLive = (): ReaderLive => ({
	unread: {},
	refresh: {},
	userPosts: {},
	discovered: {},
})

export const userPostKey = (rssLink: string, postId: string) =>
	`${rssLink}\n${postId}`

/** The Subscription list with pushed unread counts and refresh outcomes. */
export function applyLiveFeeds(
	feeds: TimelineFeed[],
	live: ReaderLive,
): TimelineFeed[] {
	return feeds.map((feed) => {
		const unread = live.unread[feed.rssLink]
		const refresh = live.refresh[feed.rssLink]
		if (unread === undefined && (!refresh || refresh.status === 'refreshing'))
			return feed
		return {
			...feed,
			...(unread !== undefined ? { unreadCount: unread } : {}),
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
export function applyLiveItems(
	items: FeedItem[],
	live: ReaderLive,
): FeedItem[] {
	return items.map((item) => {
		const state = live.userPosts[userPostKey(item.rssLink, item.postId)]
		if (!state) return item
		const { favoriteAt: _favorite, laterAt: _later, ...rest } = item
		return {
			...rest,
			read: state.read,
			...(state.favoriteAt ? { favoriteAt: state.favoriteAt } : {}),
			...(state.laterAt ? { laterAt: state.laterAt } : {}),
		}
	})
}

/** New Posts of the open Source that the loaded list does not show yet. */
export function pendingPostCount(
	live: ReaderLive,
	source: string,
	items: FeedItem[],
): number {
	const ids = live.discovered[source]
	if (!ids?.length) return 0
	const shown = new Set(items.map((item) => item.postId))
	return ids.filter((id) => !shown.has(id)).length
}

export function isRefreshing(live: ReaderLive, rssLink: string): boolean {
	return live.refresh[rssLink]?.status === 'refreshing'
}

type Context = {
	account: { id: string } | null
	source: string
	items: FeedItem[]
}

type Options = {
	context: () => Context
	realtime?: Pick<Realtime, 'on' | 'onRefetch'>
	unread?: Pick<typeof unreadTotal, 'set' | 'refresh'>
	fetchTimeline?: (userId: string) => Promise<TimelineFeed[]>
	fetchItems?: (userId: string, source: string) => Promise<FeedItem[]>
	fetchCollection?: (
		userId: string,
		collection: 'favorite' | 'later',
	) => Promise<FeedItem[]>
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
	const fetchItems =
		options.fetchItems ?? ((userId, source) => api.getFeedItems(userId, source))
	const fetchCollection =
		options.fetchCollection ??
		((userId, collection) => api.getCollection(userId, collection))
	const state = writable<ReaderLive>(emptyLive())

	function patch(change: (live: ReaderLive) => ReaderLive) {
		state.update(change)
	}

	function rememberUserPosts(posts: FeedItem[]) {
		patch((live) => {
			const userPosts = { ...live.userPosts }
			for (const post of posts)
				userPosts[userPostKey(post.rssLink, post.postId)] = {
					read: post.read,
					...(post.favoriteAt ? { favoriteAt: post.favoriteAt } : {}),
					...(post.laterAt ? { laterAt: post.laterAt } : {}),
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

	/** The polling fallback: the same overlay, filled from REST. */
	async function refetch() {
		const { account, source, items } = options.context()
		if (!account) return
		void unread.refresh()
		const [feeds, posts] = await Promise.all([
			fetchTimeline(account.id).catch(() => null),
			!source
				? null
				: source === 'favorite' || source === 'later'
					? fetchCollection(account.id, source).catch(() => null)
					: fetchItems(account.id, source).catch(() => null),
		])
		if (feeds)
			patch((live) => {
				const counts = { ...live.unread }
				const refresh = { ...live.refresh }
				for (const feed of feeds) {
					counts[feed.rssLink] = feed.unreadCount
					refresh[feed.rssLink] = {
						status: feed.refresh?.error ? 'failed' : 'succeeded',
						refresh: feed.refresh,
						lastFetchAt: feed.lastFetchAt,
					}
				}
				return { ...live, unread: counts, refresh }
			})
		if (posts) {
			const shown = new Set(items.map((item) => item.postId))
			rememberUserPosts(posts.filter((post) => shown.has(post.postId)))
			const fresh = posts.filter((post) => !shown.has(post.postId))
			if (fresh.length > 0 && source !== 'favorite' && source !== 'later')
				discover(
					source,
					fresh.map((post) => post.postId),
				)
		}
	}

	return {
		subscribe: state.subscribe,
		/** Starts listening; returns the stop function. */
		start(): () => void {
			const offs = [
				realtime.on('unread.changed', (event) => {
					if (event.kind !== 'posts') return
					unread.set(event.unreadTotal)
					patch((live) => {
						const counts = { ...live.unread }
						for (const entry of event.sources)
							counts[entry.rssLink] = entry.unreadCount
						return { ...live, unread: counts }
					})
				}),
				realtime.on('source.refreshState', (event) => {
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
				realtime.on('posts.discovered', (event) => {
					discover(event.rssLink, event.postIds)
				}),
				realtime.on('userPost.changed', (event) => {
					patch((live) => ({
						...live,
						userPosts: {
							...live.userPosts,
							[userPostKey(event.rssLink, event.postId)]: {
								read: event.read,
								...(event.favoriteAt ? { favoriteAt: event.favoriteAt } : {}),
								...(event.laterAt ? { laterAt: event.laterAt } : {}),
							},
						},
					}))
				}),
				realtime.onRefetch(refetch),
			]
			return () => {
				for (const off of offs) off()
				state.set(emptyLive())
			}
		},
		/**
		 * The page data reloaded: it now holds the server's state, so drop the
		 * overlay except running refreshes and new Posts the list still lacks.
		 */
		loaded() {
			const { items, source } = options.context()
			const shown = new Set(items.map((item) => item.postId))
			patch((live) => ({
				unread: {},
				userPosts: {},
				refresh: Object.fromEntries(
					Object.entries(live.refresh).filter(
						([, entry]) => entry.status === 'refreshing',
					),
				),
				discovered: Object.fromEntries(
					Object.entries(live.discovered)
						.map(
							([rssLink, ids]) =>
								[
									rssLink,
									rssLink === source ? ids.filter((id) => !shown.has(id)) : ids,
								] as const,
						)
						.filter(([, ids]) => ids.length > 0),
				),
			}))
		},
		refetch,
	}
}

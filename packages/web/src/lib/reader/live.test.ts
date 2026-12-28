import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import type { PostPage, PostSummary, TimelineFeed } from '../api.ts'
import type { RealtimeEventName, RealtimeEvents } from '../realtime/events.ts'
import {
	applyLiveFeeds,
	applyLiveItems,
	createReaderLive,
	emptyLive,
	isRefreshing,
	listShowsSources,
	pendingPostCount,
} from './live.ts'
import { NEW_POSTS } from './post-list.ts'

const link = 'https://example.com/feed'

function item(postId: string, patch: Partial<PostSummary> = {}): PostSummary {
	return {
		postId,
		rssLink: link,
		link: `https://example.com/${postId}`,
		pubDate: '',
		contentSnippet: '',
		read: false,
		canSubscribe: false,
		subscribed: true,
		...patch,
	}
}

function feed(patch: Partial<TimelineFeed> = {}): TimelineFeed {
	return {
		rssLink: link,
		postCount: 2,
		unreadCount: 2,
		notify: false,
		notifyEmail: false,
		notifyPush: false,
		...patch,
	}
}

function fakeRealtime() {
	const handlers = new Map<string, Set<(payload: never) => void>>()
	const refetchers = new Set<() => unknown>()
	return {
		on<N extends RealtimeEventName>(
			name: N,
			handler: (payload: RealtimeEvents[N]) => void,
		) {
			const set = handlers.get(name) ?? new Set()
			handlers.set(name, set)
			set.add(handler as (payload: never) => void)
			return () => set.delete(handler as (payload: never) => void)
		},
		onRefetch(handler: () => unknown) {
			refetchers.add(handler)
			return () => refetchers.delete(handler)
		},
		emit<N extends RealtimeEventName>(name: N, payload: RealtimeEvents[N]) {
			for (const handler of handlers.get(name) ?? []) handler(payload as never)
		},
		async refetch() {
			for (const handler of refetchers) await handler()
		},
		listeners: () =>
			[...handlers.values()].reduce((n, set) => n + set.size, 0) +
			refetchers.size,
	}
}

function setup(
	context: { source: string; items: PostSummary[] } = {
		source: link,
		items: [item('a'), item('b')],
	},
) {
	const realtime = fakeRealtime()
	const totals: number[] = []
	let server = {
		feeds: [feed()],
		items: context.items,
	}
	const live = createReaderLive({
		context: () => ({
			account: { id: 'u1' },
			feeds: [
				feed(),
				feed({ rssLink: 'https://example.com/video', kind: 'video' }),
			],
			kind: 'all' as const,
			request: () => ({
				userId: 'u1',
				query: { list: 'subscription' as const, rssLink: link },
				order: 'newest' as const,
			}),
			...context,
		}),
		realtime,
		unread: {
			set: (n) => totals.push(n),
			refresh: async () => {},
		},
		fetchTimeline: async () => server.feeds,
		fetchPage: async () => ({
			posts: server.items,
			nextCursor: null,
			endCursor: null,
		}),
	})
	return {
		live,
		realtime,
		totals,
		context,
		setServer: (next: Partial<typeof server>) => {
			server = { ...server, ...next }
		},
	}
}

test('unread.changed (posts) sets the Subscriptions badge and per-Source counts; notification counts are ignored', () => {
	const h = setup()
	h.live.start()
	h.realtime.emit('unread.changed', {
		userId: 'u1',
		kind: 'notifications',
		unreadCount: 9,
	})
	assert.deepEqual(h.totals, [])
	h.realtime.emit('unread.changed', {
		userId: 'u1',
		kind: 'posts',
		unreadTotal: 7,
		sources: [{ rssLink: link, unreadCount: 5 }],
	})
	assert.deepEqual(h.totals, [7])
	assert.equal(applyLiveFeeds([feed()], get(h.live))[0]!.unreadCount, 5)
})

test("source.refreshState shows anyone's refresh running, then the stored outcome", () => {
	const h = setup()
	h.live.start()
	h.realtime.emit('source.refreshState', {
		rssLink: link,
		status: 'refreshing',
		refresh: {},
	})
	assert.equal(isRefreshing(get(h.live), link), true)
	h.realtime.emit('source.refreshState', {
		rssLink: link,
		status: 'failed',
		refresh: { error: 'Provider unavailable (503)', manualAt: 5 },
		lastFetchAt: '2026-11-24T10:00:00.000Z',
	})
	assert.equal(isRefreshing(get(h.live), link), false)
	const [patched] = applyLiveFeeds([feed()], get(h.live))
	assert.equal(patched!.refresh?.error, 'Provider unavailable (503)')
	assert.equal(patched!.lastFetchAt, '2026-11-24T10:00:00.000Z')
})

test('posts.discovered counts new Posts for the open Source without inserting them; a reload that shows them clears the bar', () => {
	const h = setup()
	h.live.start()
	h.realtime.emit('posts.discovered', {
		userId: 'u1',
		rssLink: link,
		postIds: ['c', 'd'],
	})
	h.realtime.emit('posts.discovered', {
		userId: 'u1',
		rssLink: link,
		postIds: ['d', 'a'],
	})
	assert.equal(pendingPostCount(get(h.live), link, h.context.items), 2)
	assert.equal(pendingPostCount(get(h.live), 'other', h.context.items), 0)
	// Showing them reloads the list; the reloaded list now has them.
	h.context.items = [item('a'), item('b'), item('c'), item('d')]
	h.live.listReloaded()
	assert.equal(pendingPostCount(get(h.live), link, h.context.items), 0)
})

test('New posts counts new Posts of every Subscription in the Kind tab', () => {
	const h = setup({ source: NEW_POSTS, items: [item('a')] })
	h.live.start()
	const feeds = [
		feed(),
		feed({ rssLink: 'https://example.com/video', kind: 'video' }),
	]
	h.realtime.emit('posts.discovered', {
		userId: 'u1',
		rssLink: link,
		postIds: ['c'],
	})
	h.realtime.emit('posts.discovered', {
		userId: 'u1',
		rssLink: 'https://example.com/video',
		postIds: ['v', 'a'],
	})
	const live = get(h.live)
	assert.equal(
		pendingPostCount(live, NEW_POSTS, h.context.items, feeds, 'all'),
		2,
	)
	assert.equal(
		pendingPostCount(live, NEW_POSTS, h.context.items, feeds, 'video'),
		1,
	)
	assert.equal(
		pendingPostCount(live, NEW_POSTS, h.context.items, feeds, 'podcast'),
		0,
	)
	assert.equal(pendingPostCount(live, 'favorite', h.context.items, feeds), 0)
	h.live.listReloaded()
	assert.equal(pendingPostCount(get(h.live), NEW_POSTS, [], feeds, 'all'), 0)
})

test('userPosts.readChanged (Mark all as read in any tab) asks the open list to load again', () => {
	const reloads: string[][] = []
	const realtime = fakeRealtime()
	const live = createReaderLive({
		context: () => ({
			account: { id: 'u1' },
			source: link,
			items: [],
			feeds: [],
			kind: 'all',
			request: () => null,
		}),
		realtime,
		unread: { set: () => {}, refresh: async () => {} },
		onBulkRead: (links) => reloads.push(links),
	})
	live.start()
	realtime.emit('userPost.changed', {
		userId: 'u1',
		postId: 'a',
		rssLink: link,
		read: false,
		favoriteAt: 'f',
		laterAt: null,
	})
	realtime.emit('userPosts.readChanged', {
		userId: 'u1',
		read: true,
		rssLinks: [link],
		count: 4,
	})
	assert.deepEqual(reloads, [[link]])
	// The reloaded list's read state wins; other marks stay.
	const [a] = applyLiveItems([item('a', { read: true })], get(live))
	assert.equal(a!.read, true)
	assert.equal(a!.favoriteAt, 'f')
	// A bulk change in another Source keeps this Source's overrides.
	realtime.emit('userPost.changed', {
		userId: 'u1',
		postId: 'b',
		rssLink: link,
		read: true,
		favoriteAt: null,
		laterAt: null,
	})
	realtime.emit('userPosts.readChanged', {
		userId: 'u1',
		read: true,
		rssLinks: ['https://example.com/other'],
		count: 1,
	})
	const [b] = applyLiveItems([item('b', { read: false })], get(live))
	assert.equal(b!.read, true)
})

test('a bulk change reloads only a list that can show it', () => {
	const feeds = [
		feed(),
		feed({ rssLink: 'https://example.com/video', kind: 'video' }),
	]
	assert.equal(listShowsSources(link, feeds, 'all', [link]), true)
	assert.equal(
		listShowsSources('https://example.com/video', feeds, 'all', [link]),
		false,
	)
	assert.equal(listShowsSources(NEW_POSTS, feeds, 'video', [link]), false)
	assert.equal(listShowsSources(NEW_POSTS, feeds, 'all', [link]), true)
	assert.equal(listShowsSources('later', feeds, 'all', [link]), true)
})

test('userPost.changed syncs read, Favorite and Later from other tabs', () => {
	const h = setup()
	h.live.start()
	h.realtime.emit('userPost.changed', {
		userId: 'u1',
		postId: 'a',
		rssLink: link,
		read: true,
		favoriteAt: '2026-11-24T10:00:00.000Z',
		laterAt: null,
	})
	const [a, b] = applyLiveItems(
		[item('a', { laterAt: 'x' }), item('b')],
		get(h.live),
	)
	assert.equal(a!.read, true)
	assert.equal(a!.favoriteAt, '2026-11-24T10:00:00.000Z')
	assert.equal(a!.laterAt, undefined)
	assert.equal(b!.read, false)
})

test('the polling fallback fills the same overlay from REST', async () => {
	const h = setup()
	h.live.start()
	h.setServer({
		feeds: [feed({ unreadCount: 3, refresh: { manualAt: 9 } })],
		items: [item('new'), item('a', { read: true }), item('b')],
	})
	await h.realtime.refetch()
	const live = get(h.live)
	assert.equal(applyLiveFeeds([feed()], live)[0]!.unreadCount, 3)
	assert.equal(applyLiveFeeds([feed()], live)[0]!.refresh?.manualAt, 9)
	assert.equal(applyLiveItems(h.context.items, live)[0]!.read, true)
	assert.equal(pendingPostCount(live, link, h.context.items), 1)
})

test('a reload drops the overlay but keeps running refreshes; stop releases every listener', () => {
	const h = setup()
	const stop = h.live.start()
	h.realtime.emit('source.refreshState', {
		rssLink: link,
		status: 'refreshing',
		refresh: {},
	})
	h.realtime.emit('userPost.changed', {
		userId: 'u1',
		postId: 'a',
		rssLink: link,
		read: true,
		favoriteAt: null,
		laterAt: null,
	})
	h.live.loaded()
	assert.equal(isRefreshing(get(h.live), link), true)
	assert.deepEqual(get(h.live).userPosts, {})
	stop()
	assert.equal(h.realtime.listeners(), 0)
})

test('a Source loading its older Posts shows as refreshing until the load ends, and each stored page reaches its list', () => {
	const reloads: [string[], boolean][] = []
	const realtime = fakeRealtime()
	const live = createReaderLive({
		context: () => ({
			account: { id: 'u1' },
			source: link,
			items: [],
			feeds: [feed()],
			kind: 'all' as const,
			request: () => null,
		}),
		realtime,
		unread: { set: () => {}, refresh: async () => {} },
		onOlderPosts: (links, finished) => reloads.push([links, finished]),
	})
	live.start()
	// From GET /feed when the page loaded.
	assert.equal(
		isRefreshing(get(live), link, feed({ olderPosts: 'loading' })),
		true,
	)
	assert.equal(isRefreshing(get(live), link, feed()), false)

	realtime.emit('source.olderPosts', {
		rssLink: link,
		state: 'loading',
		loaded: 0,
	})
	assert.equal(isRefreshing(get(live), link, feed()), true)
	assert.deepEqual(reloads, [[[link], false]])
	// A crawl finishing meanwhile does not end it.
	realtime.emit('source.refreshState', {
		rssLink: link,
		status: 'succeeded',
		refresh: {},
	})
	assert.equal(isRefreshing(get(live), link, feed()), true)

	realtime.emit('source.olderPosts', {
		rssLink: link,
		state: 'complete',
		loaded: 120,
	})
	assert.equal(
		isRefreshing(get(live), link, feed({ olderPosts: 'loading' })),
		false,
	)
	assert.equal(applyLiveFeeds([feed()], get(live))[0]!.olderPosts, 'complete')
	assert.deepEqual(reloads, [
		[[link], false],
		[[link], true],
	])
})

test('the polling fallback reads the older-Posts state from REST', async () => {
	const h = setup()
	h.live.start()
	h.setServer({ feeds: [feed({ olderPosts: 'loading' })] })
	await h.realtime.refetch()
	assert.equal(isRefreshing(get(h.live), link), true)
	h.live.loaded()
	assert.equal(isRefreshing(get(h.live), link), false)
})

test('without the event stream, each poll lets a list continue while older Posts load, and once more when they end', async () => {
	const arrivals: [string[], boolean][] = []
	const realtime = fakeRealtime()
	let feeds = [feed({ olderPosts: 'loading' })]
	const live = createReaderLive({
		context: () => ({
			account: { id: 'u1' },
			source: link,
			items: [],
			// What `GET /feed` said when the page loaded.
			feeds: [feed({ olderPosts: 'loading' })],
			kind: 'all' as const,
			request: () => null,
		}),
		realtime,
		unread: { set: () => {}, refresh: async () => {} },
		fetchTimeline: async () => feeds,
		onOlderPosts: (links, finished) => arrivals.push([links, finished]),
	})
	live.start()
	await realtime.refetch()
	feeds = [feed({ olderPosts: 'complete' })]
	await realtime.refetch()
	await realtime.refetch()

	assert.deepEqual(arrivals, [
		[[link], false],
		[[link], true],
	])
})

test('without the event stream, a load that ended before the first poll still lets its list continue', async () => {
	const arrivals: [string[], boolean][] = []
	const realtime = fakeRealtime()
	const live = createReaderLive({
		context: () => ({
			account: { id: 'u1' },
			source: link,
			items: [],
			feeds: [feed({ olderPosts: 'loading' })],
			kind: 'all' as const,
			request: () => null,
		}),
		realtime,
		unread: { set: () => {}, refresh: async () => {} },
		fetchTimeline: async () => [feed({ olderPosts: 'complete' })],
		onOlderPosts: (links, finished) => arrivals.push([links, finished]),
	})
	live.start()
	await realtime.refetch()
	await realtime.refetch()

	assert.deepEqual(arrivals, [[[link], true]])
})

test('without the event stream, a failed load whose retry finished between polls lets its list continue once', async () => {
	const arrivals: [string[], boolean][] = []
	const realtime = fakeRealtime()
	let feeds = [feed({ olderPosts: 'failed' })]
	const live = createReaderLive({
		context: () => ({
			account: { id: 'u1' },
			source: link,
			items: [],
			feeds: [feed({ olderPosts: 'failed' })],
			kind: 'all' as const,
			request: () => null,
		}),
		realtime,
		unread: { set: () => {}, refresh: async () => {} },
		fetchTimeline: async () => feeds,
		onOlderPosts: (links, finished) => arrivals.push([links, finished]),
	})
	live.start()
	// Still failed: nothing arrived.
	await realtime.refetch()
	assert.deepEqual(arrivals, [])
	feeds = [feed({ olderPosts: 'complete' })]
	await realtime.refetch()
	await realtime.refetch()

	assert.deepEqual(arrivals, [[[link], true]])
})

test('without the event stream, a load that stopped brings no Posts; one a refresh restarted does', async () => {
	const arrivals: [string[], boolean][] = []
	const realtime = fakeRealtime()
	let feeds = [feed({ olderPosts: 'unreachable' })]
	const live = createReaderLive({
		context: () => ({
			account: { id: 'u1' },
			source: link,
			items: [],
			feeds: [feed({ olderPosts: 'failed' })],
			kind: 'all' as const,
			request: () => null,
		}),
		realtime,
		unread: { set: () => {}, refresh: async () => {} },
		fetchTimeline: async () => feeds,
		onOlderPosts: (links, finished) => arrivals.push([links, finished]),
	})
	live.start()
	await realtime.refetch()
	assert.deepEqual(arrivals, [])
	feeds = [feed({ olderPosts: 'complete' })]
	await realtime.refetch()
	assert.deepEqual(arrivals, [[[link], true]])
})

test('a refetch that started before a reload or stop is dropped, never laid over fresh data', async () => {
	const realtime = fakeRealtime()
	let answer: (feeds: TimelineFeed[]) => void = () => {}
	const live = createReaderLive({
		context: () => ({
			account: { id: 'u1' },
			source: link,
			items: [item('a'), item('b')],
			feeds: [],
			kind: 'all',
			request: () => null,
		}),
		realtime,
		unread: { set: () => {}, refresh: async () => {} },
		fetchTimeline: () =>
			new Promise<TimelineFeed[]>((resolve) => {
				answer = resolve
			}),
	})
	const stop = live.start()

	// The reader reloaded (say, after marking a Post read) while the refetch ran.
	const stale = realtime.refetch()
	live.loaded()
	answer([feed({ unreadCount: 7 })])
	await stale
	assert.deepEqual(get(live), emptyLive())

	// Signing out (or another account signing in) while a refetch runs.
	const afterStop = realtime.refetch()
	stop()
	answer([feed({ unreadCount: 7 })])
	await afterStop
	assert.deepEqual(get(live), emptyLive())
})

function slowPage() {
	let answer: (page: PostPage) => void = () => {}
	const fetchPage = () =>
		new Promise<PostPage>((resolve) => {
			answer = resolve
		})
	return { fetchPage, answer: (page: PostPage) => answer(page) }
}

test('a refetch that started before the list reloaded never marks its Posts as new', async () => {
	const realtime = fakeRealtime()
	let items = [item('a'), item('b')]
	const page = slowPage()
	const live = createReaderLive({
		context: () => ({
			account: { id: 'u1' },
			source: link,
			items,
			feeds: [],
			kind: 'all',
			request: () => ({ userId: 'u1', query: {}, order: 'newest' }) as never,
		}),
		realtime,
		unread: { set: () => {}, refresh: async () => {} },
		fetchTimeline: async () => [],
		fetchPage: page.fetchPage,
	})
	live.start()
	const stale = realtime.refetch()
	// Show new posts: the list loads Post c, then tells live it reloaded.
	items = [item('c'), item('a'), item('b')]
	live.listReloaded()
	page.answer({
		posts: [item('c'), item('a'), item('b')],
		nextCursor: null,
		endCursor: null,
	})
	await stale
	assert.deepEqual(get(live).discovered, {})
})

test('a live change during a refetch is not undone by the older answer', async () => {
	const realtime = fakeRealtime()
	const page = slowPage()
	const live = createReaderLive({
		context: () => ({
			account: { id: 'u1' },
			source: link,
			items: [item('a')],
			feeds: [],
			kind: 'all',
			request: () => ({ userId: 'u1', query: {}, order: 'newest' }) as never,
		}),
		realtime,
		unread: { set: () => {}, refresh: async () => {} },
		fetchTimeline: async () => [],
		fetchPage: page.fetchPage,
	})
	live.start()
	const stale = realtime.refetch()
	realtime.emit('userPost.changed', {
		userId: 'u1',
		postId: 'a',
		rssLink: link,
		read: true,
		favoriteAt: 'f',
		laterAt: null,
	})
	page.answer({
		posts: [item('a', { favoriteAt: undefined })],
		nextCursor: null,
		endCursor: null,
	})
	await stale
	assert.equal(get(live).userPosts.a?.favoriteAt, 'f')
})

function slowTimeline() {
	let answer: (feeds: TimelineFeed[]) => void = () => {}
	const fetchTimeline = () =>
		new Promise<TimelineFeed[]>((resolve) => {
			answer = resolve
		})
	return { fetchTimeline, answer: (feeds: TimelineFeed[]) => answer(feeds) }
}

function liveWith(fetchTimeline: (userId: string) => Promise<TimelineFeed[]>) {
	const realtime = fakeRealtime()
	const live = createReaderLive({
		context: () => ({
			account: { id: 'u1' },
			source: link,
			items: [],
			feeds: [],
			kind: 'all',
			request: () => null,
		}),
		realtime,
		unread: { set: () => {}, refresh: async () => {} },
		fetchTimeline,
	})
	live.start()
	return { live, realtime }
}

test('a live change for one Source keeps what a refetch brings for the others', async () => {
	const other = 'https://other.test/feed'
	const timeline = slowTimeline()
	const { live, realtime } = liveWith(timeline.fetchTimeline)
	// The stream reconnects: its catch-up refetch runs while events arrive again.
	const catchUp = realtime.refetch()
	realtime.emit('unread.changed', {
		kind: 'posts',
		unreadTotal: 1,
		sources: [{ rssLink: other, unreadCount: 1 }],
	} as never)
	timeline.answer([
		feed({ rssLink: link, unreadCount: 5 }),
		feed({ rssLink: other, unreadCount: 9 }),
	])
	await catchUp
	assert.equal(get(live).unread[link], 5)
	assert.equal(get(live).unread[other], 1)
})

test('a refresh that started during a refetch keeps showing as running', async () => {
	const timeline = slowTimeline()
	const { live, realtime } = liveWith(timeline.fetchTimeline)
	const stale = realtime.refetch()
	realtime.emit('source.refreshState', {
		rssLink: link,
		status: 'refreshing',
		refresh: null,
		lastFetchAt: null,
	} as never)
	timeline.answer([feed({ rssLink: link })])
	await stale
	assert.equal(get(live).refresh[link]?.status, 'refreshing')
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import type { PostPage, PostSummary } from '../api.ts'
import type { Filters } from './filters.ts'
import {
	createPostList,
	listOrder,
	listQuery,
	listSummary,
	awaitsOlderPosts,
	olderPostsNotes,
	NEW_POSTS,
	UNDO_MS,
	type PostListState,
} from './post-list.ts'

const filters = (patch: Partial<Filters> = {}): Filters => ({
	search: '',
	unread: false,
	favorites: false,
	kind: 'all',
	source: '',
	sort: 'publication',
	showTopics: true,
	...patch,
})

const row = (
	postId: string,
	patch: Partial<PostSummary> = {},
): PostSummary => ({
	postId,
	rssLink: 'https://example.com/feed',
	title: postId,
	link: `https://example.com/${postId}`,
	pubDate: '2026-11-28T10:00:00.000Z',
	contentSnippet: '',
	read: false,
	canSubscribe: false,
	subscribed: true,
	kind: 'posts',
	...patch,
})

function fakeTimers() {
	let at = 0
	const pending = new Map<number, { due: number; run: () => void }>()
	let next = 1
	return {
		now: () => at,
		setTimeout: (run: () => void, ms: number) => {
			const id = next++
			pending.set(id, { due: at + ms, run })
			return id
		},
		clearTimeout: (id: number) => void pending.delete(id),
		advance(ms: number) {
			at += ms
			for (const [id, entry] of [...pending])
				if (entry.due <= at) {
					pending.delete(id)
					entry.run()
				}
		},
	}
}

function harness(pages: Record<string, PostPage>) {
	const calls: string[] = []
	const timers = fakeTimers()
	let changed = 0
	const list = createPostList({
		listPosts: async (_user, query, page) => {
			const key = `${query.list}:${query.rssLink ?? ''}:${query.kind ?? ''}:${query.search ?? ''}:${page?.order}:${page?.cursor ?? ''}`
			calls.push(key)
			const found = pages[key]
			if (!found) throw new Error(`no page ${key}`)
			return structuredClone(found)
		},
		markListRead: async (_user, query) => {
			calls.push(`read:${query.list}:${query.foundBefore}`)
			for (const page of Object.values(pages))
				for (const post of page.posts) post.read = true
			return { batchId: 'batch-1', count: 2 }
		},
		markPostsUnread: async (_user, batchId) => {
			calls.push(`unread:${batchId}`)
			for (const page of Object.values(pages))
				for (const post of page.posts)
					if (post.postId === 'a' || post.postId === 'b') post.read = false
			return { count: 2 }
		},
		setRead: async (_user, postId, read) => {
			calls.push(`setRead:${postId}:${read}`)
			return { postId, read }
		},
		onChanged: () => {
			changed++
		},
		timers,
	})
	return { list, calls, timers, changed: () => changed }
}

const firstPage = (
	posts: PostSummary[],
	next: string | null = null,
): PostPage => ({
	posts,
	nextCursor: next,
	endCursor: posts.at(-1)?.postId ?? null,
	foundBefore: '2026-11-28T12:00:00.000Z',
	count: posts.length + (next ? 1 : 0),
	listCount: 9,
})

test('each view asks the server for its own list, filters and order', () => {
	assert.deepEqual(
		listQuery(
			NEW_POSTS,
			filters({ search: ' rust ', favorites: true }),
			'video',
		),
		{
			list: 'new',
			kind: 'video',
			search: 'rust',
			favorites: true,
		},
	)
	assert.deepEqual(
		listQuery(
			'https://example.com/feed',
			filters({ unread: true, kind: 'video' }),
			'video',
		),
		{ list: 'subscription', rssLink: 'https://example.com/feed', unread: true },
	)
	assert.deepEqual(
		listQuery(
			'favorite',
			filters({ kind: 'podcast', source: 's', unread: true }),
			'all',
		),
		{ list: 'favorite', kind: 'podcast', source: 's' },
	)
	const lengthy = filters({ length: 'short', progress: 'in-progress' })
	assert.deepEqual(listQuery('later', lengthy, 'all'), {
		list: 'later',
		length: 'short',
		progress: 'in-progress',
	})
	assert.deepEqual(listQuery('favorite', lengthy, 'all'), { list: 'favorite' })
	assert.equal(listOrder(NEW_POSTS, 'publication-asc'), 'oldest')
	assert.equal(listOrder('favorite', 'favorite'), 'favorited-newest')
	assert.equal(listOrder('later', 'oldest'), 'added-oldest')
	assert.equal(listOrder('later', 'newest'), 'added-newest')
	assert.equal(
		listOrder(NEW_POSTS, 'favorite'),
		'newest',
		'another view’s sort falls back',
	)
})

test('pages load in order and a stale response never replaces a newer list', async () => {
	const { list } = harness({
		'new::::newest:': firstPage([row('a'), row('b')], 'c1'),
		'new::::newest:c1': {
			posts: [row('b'), row('c')],
			nextCursor: null,
			endCursor: 'c',
		},
		'new::video::newest:': firstPage([row('v')]),
	})
	await list.show({
		userId: 'u',
		view: NEW_POSTS,
		filters: filters(),
		kind: 'all',
	})
	assert.deepEqual(
		get(list).items.map((item) => item.postId),
		['a', 'b'],
	)
	assert.equal(get(list).count, 3)
	await list.loadMore()
	assert.deepEqual(
		get(list).items.map((item) => item.postId),
		['a', 'b', 'c'],
		'a Post on two pages shows once',
	)
	assert.equal(get(list).nextCursor, null)
	await list.loadMore()
	await list.show({
		userId: 'u',
		view: NEW_POSTS,
		filters: filters(),
		kind: 'video',
	})
	assert.deepEqual(
		get(list).items.map((item) => item.postId),
		['v'],
	)
})

test('an article becomes read when the reader leaves it, and leaves New posts with the selection on the next unread Post', async () => {
	const { list, calls, changed } = harness({
		'new::::newest:': firstPage([
			row('a'),
			row('b'),
			row('c', { read: true }),
			row('d'),
		]),
	})
	await list.show({
		userId: 'u',
		view: NEW_POSTS,
		filters: filters(),
		kind: 'all',
	})
	list.open(row('b'))
	await list.leave()
	assert.deepEqual(calls.slice(-1), ['setRead:b:true'])
	assert.deepEqual(
		get(list).items.map((item) => item.postId),
		['a', 'c', 'd'],
	)
	assert.equal(get(list).focusPostId, 'd', 'skips the read Post')
	assert.equal(get(list).count, 3)
	assert.equal(changed(), 1)
})

test('a video stays unread on leave, and a Post the reader marked unread while open is never marked again', async () => {
	const { list, calls } = harness({
		'new::::newest:': firstPage([row('v', { kind: 'video' }), row('a')]),
	})
	await list.show({
		userId: 'u',
		view: NEW_POSTS,
		filters: filters(),
		kind: 'all',
	})
	list.open(row('v', { kind: 'video' }))
	await list.leave()
	list.open(row('a'))
	list.touch('a')
	await list.leave()
	assert.equal(calls.filter((call) => call.startsWith('setRead')).length, 0)
	assert.deepEqual(
		get(list).items.map((item) => item.postId),
		['v', 'a'],
	)
})

test('a video its last save finished after the reader left it leaves New posts; the open one stays', async () => {
	const { list } = harness({
		'new::::newest:': firstPage([
			row('v', { kind: 'video' }),
			row('w', { kind: 'video' }),
			row('a'),
		]),
	})
	await list.show({
		userId: 'u',
		view: NEW_POSTS,
		filters: filters(),
		kind: 'all',
	})
	list.open(row('v', { kind: 'video' }))
	await list.leave()
	list.open(row('w', { kind: 'video' }))
	// The save sent on leaving v answers now: it read v.
	list.finished('v', { position: 905, duration: 1000 })
	// w is open: finishing it waits for the reader to leave it.
	list.finished('w', { position: 950, duration: 1000 })
	assert.deepEqual(
		get(list).items.map((item) => [item.postId, item.read]),
		[
			['w', true],
			['a', false],
		],
	)
	assert.equal(get(list).focusPostId, 'w')
	await list.leave()
	assert.deepEqual(
		get(list).items.map((item) => item.postId),
		['a'],
	)
})

test('a read Post leaves New posts on leave even when it was read before opening; a Subscription keeps it', async () => {
	const { list, calls } = harness({
		'new::::newest:': firstPage([row('a'), row('b')]),
		'subscription:https://example.com/feed:::newest:': firstPage([
			row('a'),
			row('b'),
		]),
	})
	await list.show({
		userId: 'u',
		view: NEW_POSTS,
		filters: filters(),
		kind: 'all',
	})
	list.patch('a', { read: true })
	list.open(row('a', { read: true }))
	await list.leave()
	assert.deepEqual(
		get(list).items.map((item) => item.postId),
		['b'],
	)
	assert.equal(get(list).focusPostId, 'b')
	assert.equal(get(list).focusIsNext, true)

	await list.show({
		userId: 'u',
		view: 'https://example.com/feed',
		filters: filters(),
		kind: 'all',
	})
	list.open(row('b'))
	await list.leave()
	assert.deepEqual(
		get(list).items.map((item) => item.postId),
		['a', 'b'],
	)
	assert.equal(get(list).items[1]?.read, true)
	assert.ok(calls.includes('setRead:b:true'))
})

test('Mark all as read sends the cutoff from the first page, lists again, and Undo names its batch', async () => {
	const { list, calls, timers } = harness({
		'subscription:https://example.com/feed:::newest:': firstPage([
			row('a'),
			row('b'),
			row('c', { read: true }),
		]),
	})
	await list.show({
		userId: 'u',
		view: 'https://example.com/feed',
		filters: filters(),
		kind: 'all',
	})
	await list.markAllRead()
	assert.ok(calls.includes('read:subscription:2026-11-28T12:00:00.000Z'))
	assert.deepEqual(
		get(list).items.map((item) => item.read),
		[true, true, true],
	)
	assert.deepEqual(get(list).undo, {
		batchId: 'batch-1',
		count: 2,
		paused: false,
	})
	await list.undo()
	assert.ok(calls.includes('unread:batch-1'))
	assert.deepEqual(
		get(list).items.map((item) => item.read),
		[false, false, true],
	)
	assert.equal(get(list).undo, null)
	timers.advance(UNDO_MS)
})

test('the Undo toast stays about 8 seconds, longer while it has hover or focus', async () => {
	const { list, timers } = harness({
		'new::::newest:': firstPage([row('a'), row('b')]),
	})
	await list.show({
		userId: 'u',
		view: NEW_POSTS,
		filters: filters(),
		kind: 'all',
	})
	await list.markAllRead()
	assert.ok(get(list).undo)
	timers.advance(5000)
	list.pauseUndo()
	timers.advance(10_000)
	assert.ok(get(list).undo, 'held while paused')
	list.resumeUndo()
	timers.advance(2999)
	assert.ok(get(list).undo)
	timers.advance(1)
	assert.equal(get(list).undo, null)
})

test('removing a Post from the open collection takes it out of the list', async () => {
	const { list } = harness({
		'favorite::::favorited-newest:': firstPage([
			row('a', { favoriteAt: 'x' }),
			row('b', { favoriteAt: 'y' }),
		]),
	})
	await list.show({
		userId: 'u',
		view: 'favorite',
		filters: filters({ sort: 'favorite' }),
		kind: 'all',
	})
	list.patch('a', { favoriteAt: undefined })
	assert.deepEqual(
		get(list).items.map((item) => item.postId),
		['b'],
	)
	assert.equal(get(list).count, 1)
	list.patch('b', { laterAt: 'z' })
	assert.equal(get(list).items[0]?.laterAt, 'z')
})

test('a newer search settles the one it replaced', async () => {
	const { list } = harness({
		'new::::newest:': firstPage([row('a')]),
		'new:::b:newest:': firstPage([row('b')]),
	})
	await list.show({
		userId: 'u',
		view: NEW_POSTS,
		filters: filters(),
		kind: 'all',
	})
	const first = list.show({
		userId: 'u',
		view: NEW_POSTS,
		filters: filters({ search: 'a' }),
		kind: 'all',
	})
	const second = list.show({
		userId: 'u',
		view: NEW_POSTS,
		filters: filters({ search: 'b' }),
		kind: 'all',
	})
	await first
	assert.deepEqual(
		get(list).items.map((item) => item.postId),
		['a'],
	)
	void second
})

const state = (patch: Partial<PostListState> = {}): PostListState => ({
	view: NEW_POSTS,
	items: [],
	nextCursor: null,
	endCursor: null,
	olderPages: 0,
	foundBefore: '2026-11-28T12:00:00.000Z',
	count: 0,
	listCount: 0,
	loading: false,
	loadingMore: false,
	error: null,
	moreError: null,
	focusPostId: '',
	focusIsNext: false,
	markingAll: false,
	undo: null,
	message: '',
	...patch,
})
const feeds = [
	{
		rssLink: 'a',
		kind: 'posts' as const,
		unreadCount: 3,
		postCount: 9,
		notify: false,
		notifyEmail: false,
		notifyPush: false,
	},
	{
		rssLink: 'v',
		kind: 'video' as const,
		unreadCount: 2,
		postCount: 5,
		notify: false,
		notifyEmail: false,
		notifyPush: false,
	},
]

test('New posts counts its unread Posts live, per Kind tab, and is caught up once it loads empty', () => {
	const items = [row('a')]
	const summary = listSummary({
		view: NEW_POSTS,
		state: state({ items, count: 5 }),
		filters: filters(),
		kind: 'all',
		feeds,
		items,
	})
	assert.deepEqual(summary, {
		filtered: false,
		count: 5,
		listCount: 5,
		canMarkAll: true,
		offersNewPosts: true,
	})
	assert.equal(
		listSummary({
			view: NEW_POSTS,
			state: state({ items, count: 5 }),
			filters: filters(),
			kind: 'video',
			feeds,
			items,
		}).count,
		2,
	)
	const caughtUp = listSummary({
		view: NEW_POSTS,
		state: state(),
		filters: filters(),
		kind: 'all',
		feeds,
		items: [],
	})
	assert.deepEqual(
		[caughtUp.count, caughtUp.listCount, caughtUp.canMarkAll],
		[0, 0, false],
	)
	const searched = listSummary({
		view: NEW_POSTS,
		state: state({ items, count: 1 }),
		filters: filters({ search: 'x', sort: 'publication-asc' }),
		kind: 'all',
		feeds,
		items,
	})
	assert.deepEqual(
		[
			searched.filtered,
			searched.count,
			searched.listCount,
			searched.offersNewPosts,
		],
		[true, 1, 5, false],
	)
})

test('a filtered Subscription offers Mark all as read only while it shows an unread Post', () => {
	const view = 'a'
	const read = [row('r', { read: true })]
	const base = {
		view,
		filters: filters({ search: 'go' }),
		kind: 'all' as const,
		feeds,
	}
	assert.equal(
		listSummary({
			...base,
			state: state({ view, items: read, count: 1 }),
			items: read,
		}).canMarkAll,
		false,
	)
	const unread = [row('u')]
	assert.equal(
		listSummary({
			...base,
			state: state({ view, items: unread, count: 1 }),
			items: unread,
		}).canMarkAll,
		true,
	)
	assert.equal(
		listSummary({
			...base,
			filters: filters(),
			state: state({ view, items: read, count: 1 }),
			items: read,
		}).canMarkAll,
		true,
		'unfiltered: the Subscription’s unread count decides',
	)
	assert.equal(
		listSummary({
			...base,
			view: 'favorite',
			filters: filters(),
			state: state({ view: 'favorite', items: unread }),
			items: unread,
		}).canMarkAll,
		false,
		'never in a collection',
	)
})

test('a failed next page waits for Try again instead of retrying by itself', async () => {
	let fail = true
	const calls: string[] = []
	const list = createPostList({
		listPosts: async (_user, _query, page) => {
			calls.push(page?.cursor ?? 'first')
			if (page?.cursor && fail) throw new Error('offline')
			return page?.cursor
				? { posts: [row('b')], nextCursor: null, endCursor: 'b' }
				: firstPage([row('a')], 'c1')
		},
		timers: fakeTimers(),
	})
	await list.show({
		userId: 'u',
		view: NEW_POSTS,
		filters: filters(),
		kind: 'all',
	})
	await list.loadMore()
	assert.ok(get(list).moreError)
	await list.loadMore()
	assert.deepEqual(calls, ['first', 'c1'], 'no automatic retry')
	fail = false
	await list.loadMore({ retry: true })
	assert.equal(get(list).moreError, null)
	assert.deepEqual(
		get(list).items.map((item) => item.postId),
		['a', 'b'],
	)
})

test('a Post opened while the last one is still being marked read keeps the selection', async () => {
	const { list } = harness({
		'new::::newest:': firstPage([row('a'), row('b'), row('d')]),
	})
	await list.show({
		userId: 'u',
		view: NEW_POSTS,
		filters: filters(),
		kind: 'all',
	})
	list.open(row('b'))
	const leaving = list.leave()
	list.open(row('d'))
	await leaving
	assert.deepEqual(
		get(list).items.map((item) => item.postId),
		['a', 'd'],
	)
	assert.equal(get(list).focusPostId, 'd')
	assert.equal(get(list).focusIsNext, false)
})

test('a Topic lists its Posts, read ones too, per Kind tab like a Subscription; a read Post stays and Mark all as read covers the unread ones', async () => {
	assert.deepEqual(
		listQuery('topic:tech', filters({ search: 'go', unread: true }), 'video'),
		{
			list: 'topic',
			topicId: 'tech',
			kind: 'video',
			search: 'go',
			unread: true,
		},
	)
	const { list, calls } = harness({
		'topic::::newest:': firstPage([row('a'), row('b', { read: true })]),
	})
	await list.show({
		userId: 'u',
		view: 'topic:tech',
		filters: filters(),
		kind: 'all',
	})
	list.open(row('a'))
	await list.leave()
	assert.deepEqual(
		get(list).items.map((item) => item.postId),
		['a', 'b'],
	)
	await list.markAllRead()
	assert.ok(calls.includes('read:topic:2026-11-28T12:00:00.000Z'))
	const summary = listSummary({
		view: 'topic:tech',
		state: { ...get(list), items: [row('c')], count: 7, listCount: 9 },
		filters: filters(),
		kind: 'all',
		feeds: [
			{
				rssLink: 'https://example.com/feed',
				unreadCount: 4,
				postCount: 9,
				notify: false,
				notifyEmail: false,
				notifyPush: false,
			},
		],
		items: [row('c')],
	})
	assert.equal(summary.count, 7)
	assert.equal(summary.listCount, 9)
	assert.equal(summary.canMarkAll, true)
})

test('paging and Mark all as read wait for the pending search results', async () => {
	const searchCutoff = '2026-11-28T12:01:00.000Z'
	const { list, calls, timers } = harness({
		'new::::newest:': firstPage([row('old')], 'old-cursor'),
		'new:::search:newest:': {
			...firstPage([row('match')], 'search-cursor'),
			foundBefore: searchCutoff,
		},
		'new:::search:newest:search-cursor': firstPage([row('next-match')]),
	})
	const input = {
		userId: 'u',
		view: NEW_POSTS,
		filters: filters(),
		kind: 'all',
	} as const
	await list.show(input)
	const pending = list.show({
		...input,
		filters: filters({ search: 'search' }),
	})

	await list.loadMore()
	await list.markAllRead()
	assert.equal(list.request(), null)
	assert.deepEqual(calls, ['new::::newest:'])

	timers.advance(1000)
	await pending
	await list.loadMore()
	await list.markAllRead()
	assert.deepEqual(calls.slice(1), [
		'new:::search:newest:',
		'new:::search:newest:search-cursor',
		`read:new:${searchCutoff}`,
		'new:::search:newest:',
	])
	list.dispose()
})

test('a next page that returns during a new search cannot append old rows', async () => {
	const timers = fakeTimers()
	const nextPage = Promise.withResolvers<PostPage>()
	const list = createPostList({
		listPosts: async (_user, query, page) =>
			page?.cursor
				? nextPage.promise
				: query.search
					? firstPage([row('match')])
					: firstPage([row('old')], 'old-cursor'),
		timers,
	})
	const input = {
		userId: 'u',
		view: NEW_POSTS,
		filters: filters(),
		kind: 'all',
	} as const
	await list.show(input)
	const loadingMore = list.loadMore()
	const pending = list.show({
		...input,
		filters: filters({ search: 'search' }),
	})
	nextPage.resolve(firstPage([row('old-next')]))
	await loadingMore
	assert.deepEqual(
		get(list).items.map((item) => item.postId),
		['old'],
	)

	timers.advance(1000)
	await pending
	assert.deepEqual(
		get(list).items.map((item) => item.postId),
		['match'],
	)
	list.dispose()
})

test('a Subscription or a Topic in newest order waits at its end for older Posts, unless a filter hides them', () => {
	const at = (patch: Partial<PostListState> = {}) => ({
		...state({ view: 'https://example.com/feed', ...patch }),
	})
	const waits = (
		view: string,
		patch: Partial<PostListState> = {},
		filterPatch: Partial<Filters> = {},
		sourceLoading = true,
	) =>
		awaitsOlderPosts({
			view,
			state: { ...at(patch), view },
			filters: filters(filterPatch),
			kind: 'all',
			sourceLoading,
		})
	const feed = 'https://example.com/feed'
	assert.equal(waits(feed), true)
	assert.equal(waits('topic:tech'), true)
	assert.equal(waits(feed, {}, {}, false), false)
	assert.equal(waits(feed, { nextCursor: 'more' }), false)
	assert.equal(waits(feed, { loading: true }), false)
	assert.equal(waits(feed, { error: 'offline' }), false)
	assert.equal(waits(feed, { moreError: 'offline' }), false)
	assert.equal(waits(feed, {}, { unread: true }), false)
	assert.equal(waits(feed, {}, { favorites: true }), false)
	assert.equal(waits(feed, {}, { sort: 'publication-asc' }), false)
	assert.equal(waits(NEW_POSTS), false)
	assert.equal(waits('favorite'), false)
})

test('the end of a Subscription says its older Posts failed; one that loaded its whole history says nothing', () => {
	const feed = 'https://example.com/feed'
	const notes = (
		olderPosts: 'loading' | 'complete' | 'failed' | undefined,
		patch: Partial<PostListState> = {},
		filterPatch: Partial<Filters> = {},
	) =>
		olderPostsNotes({
			view: feed,
			state: state({ view: feed, ...patch }),
			filters: filters(filterPatch),
			kind: 'all',
			feeds: [
				{
					rssLink: feed,
					feedTitle: 'Feed',
					...(olderPosts ? { olderPosts } : {}),
				},
				{ rssLink: 'other', olderPosts: 'failed' },
			],
		})
	assert.deepEqual(notes('failed'), [{ kind: 'failed', sources: [] }])
	assert.deepEqual(notes('complete'), [])
	assert.deepEqual(notes('loading'), [])
	assert.deepEqual(notes(undefined), [])
	// Only at the list's true end, where older Posts would continue it.
	assert.deepEqual(notes('failed', { nextCursor: 'more' }), [])
	assert.deepEqual(notes('failed', { loading: true }), [])
	assert.deepEqual(notes('failed', { error: 'offline' }), [])
	assert.deepEqual(notes('failed', {}, { unread: true }), [])
	assert.deepEqual(notes('failed', {}, { favorites: true }), [])
	assert.deepEqual(notes('failed', {}, { sort: 'publication-asc' }), [])
	assert.deepEqual(notes('failed', {}, { search: 'zzz' }), [])
})

test('the end of a Topic names its Sources whose older Posts failed, in its Kind tab', () => {
	const topicNotes = (kind: 'all' | 'video') =>
		olderPostsNotes({
			view: 'topic:tech',
			state: state({ view: 'topic:tech' }),
			filters: filters(),
			kind,
			feeds: [
				{
					rssLink: 'a',
					feedTitle: 'Alpha',
					kind: 'video',
					olderPosts: 'failed',
				},
				{
					rssLink: 'b',
					feedTitle: 'Beta',
					kind: 'posts',
					olderPosts: 'failed',
				},
				{
					rssLink: 'c',
					feedTitle: 'Gamma',
					kind: 'video',
					olderPosts: 'complete',
				},
				{ rssLink: 'd', feedTitle: 'Delta', olderPosts: 'complete' },
			],
		})
	assert.deepEqual(topicNotes('all'), [
		{ kind: 'failed', sources: ['Alpha', 'Beta'] },
	])
	assert.deepEqual(topicNotes('video'), [
		{ kind: 'failed', sources: ['Alpha'] },
	])
	assert.deepEqual(
		olderPostsNotes({
			view: NEW_POSTS,
			state: state(),
			filters: filters(),
			kind: 'all',
			feeds: [{ rssLink: 'a', olderPosts: 'failed' }],
		}),
		[],
	)
})

test('older Posts the app stopped trying have a note of their own, beside the ones it still retries', () => {
	const notes = (view: string) =>
		olderPostsNotes({
			view,
			state: state({ view }),
			filters: filters(),
			kind: 'all',
			feeds: [
				{ rssLink: 'a', feedTitle: 'Alpha', olderPosts: 'unreachable' },
				{ rssLink: 'b', feedTitle: 'Beta', olderPosts: 'failed' },
			],
		})
	assert.deepEqual(notes('a'), [{ kind: 'unreachable', sources: [] }])
	assert.deepEqual(notes('topic:tech'), [
		{ kind: 'failed', sources: ['Beta'] },
		{ kind: 'unreachable', sources: ['Alpha'] },
	])
})

test('a platform that keeps only part of the history says so at the end of the Subscription, once nothing older is on its way', () => {
	const notes = (
		view: string,
		olderPosts?: 'loading' | 'complete' | 'failed' | 'unreachable',
		items = [row('c')],
	) =>
		olderPostsNotes({
			view,
			state: state({ view, items }),
			filters: filters(),
			kind: 'all',
			feeds: [
				{
					rssLink: 'a',
					feedTitle: 'Alpha',
					partialHistory: 'medium',
					...(olderPosts ? { olderPosts } : {}),
				},
				{ rssLink: 'b', olderPosts: 'complete' },
			],
		})
	const partial = [{ kind: 'partial', platform: 'medium' }]
	assert.deepEqual(notes('a', 'complete'), partial)
	// Followed before older Posts were loaded at all.
	assert.deepEqual(notes('a'), partial)
	assert.deepEqual(notes('a', 'loading'), [])
	assert.deepEqual(notes('a', 'failed'), [{ kind: 'failed', sources: [] }])
	assert.deepEqual(notes('a', 'unreachable'), [
		{ kind: 'unreachable', sources: [] },
	])
	assert.deepEqual(notes('b'), [])
	assert.deepEqual(notes('topic:tech', 'complete'), [])
	// Without Posts the list keeps its own empty state.
	assert.deepEqual(notes('a', 'complete', []), [])
})

/** A Post published `day` days into 2026, so rows sort by their day. */
const dated = (postId: string, day: number, patch: Partial<PostSummary> = {}) =>
	row(postId, {
		pubDate: new Date(Date.UTC(2026, 0, 1) + day * 86_400_000).toISOString(),
		...patch,
	})

/**
 * A server whose list sorts by publication time, newest first (or oldest
 * first), in pages of `size`; cursors are the last listed Post's publication
 * time, so a removed Post never breaks one. `hold`
 * keeps the next list request (only that one) waiting until `release`.
 */
function endHarness(order = 'publication', size = 50) {
	const feed = 'https://example.com/feed'
	let stored = [dated('a', 30), dated('b', 20)]
	const calls: string[] = []
	const ends: unknown[] = []
	let failEnd = false
	let failList = false
	let held: { release: () => void; promise: Promise<void> } | null = null
	const sorted = () =>
		stored.toSorted((left, right) =>
			order === 'publication-asc'
				? left.pubDate.localeCompare(right.pubDate)
				: right.pubDate.localeCompare(left.pubDate),
		)
	const list = createPostList({
		listPosts: async (_user, query, page) => {
			calls.push(page?.cursor ?? 'first')
			// The request reads the list now, then answers when released.
			const everything = sorted()
			const all = everything.filter(
				(item) =>
					(!query.unread || !item.read) &&
					(!query.favorites || !!item.favoriteAt),
			)
			const wait = held?.promise
			held = null
			if (wait) await wait
			if (failList) throw new Error('offline')
			const cursor = page?.cursor
			const rest = cursor
				? all.filter((item) =>
						order === 'publication-asc'
							? item.pubDate > cursor
							: item.pubDate < cursor,
					)
				: all
			const after = all.length - rest.length
			const posts = rest.slice(0, size)
			const endCursor = posts.at(-1)?.pubDate ?? cursor ?? null
			const nextCursor = after + size < all.length ? endCursor : null
			return page?.cursor
				? { posts, nextCursor, endCursor }
				: {
						...firstPage(posts),
						nextCursor,
						endCursor,
						count: all.length,
						listCount: everything.length,
					}
		},
		reachListEnd: async (_user, query) => {
			ends.push(query)
			if (failEnd) throw new Error('offline')
			return [feed]
		},
		timers: fakeTimers(),
	})
	return {
		list,
		calls,
		ends,
		feed,
		ids: () => get(list).items.map((item) => item.postId),
		store(posts: PostSummary[]) {
			stored = [...stored, ...posts]
		},
		remove(postId: string) {
			stored = stored.filter((post) => post.postId !== postId)
		},
		/** The server's copy of a Post changes (another tab, an archived image). */
		edit(postId: string, change: Partial<PostSummary>) {
			stored = stored.map((post) =>
				post.postId === postId ? { ...post, ...change } : post,
			)
		},
		failEnd(value: boolean) {
			failEnd = value
		},
		failList(value: boolean) {
			failList = value
		},
		hold() {
			let release!: () => void
			const promise = new Promise<void>((resolve) => {
				release = resolve
			})
			held = { promise, release }
			return release
		},
		show: (view = feed) =>
			list.show({
				userId: 'u',
				view,
				filters: filters({ sort: order }),
				kind: 'all',
			}),
	}
}

test('reaching the end asks once per end for older Posts sooner, again after each arrival; a failure stays quiet and asks again', async () => {
	const h = endHarness()
	await h.show()
	await h.list.reachEnd()
	await h.list.reachEnd()
	assert.deepEqual(h.ends, [{ list: 'subscription', rssLink: h.feed }])

	// A page arrived that shows nothing new (a search, or rows mid-Topic): ask again.
	await h.list.olderPostsArrived(false)
	await h.list.reachEnd()
	await h.list.reachEnd()
	assert.equal(h.ends.length, 2)

	h.failEnd(true)
	h.store([dated('d', 5)])
	await h.list.olderPostsArrived(false)
	await h.list.reachEnd()
	await h.list.reachEnd()
	assert.equal(h.ends.length, 4)

	await h.show('topic:tech')
	h.failEnd(false)
	await h.list.reachEnd()
	assert.deepEqual(h.ends.at(-1), { list: 'topic', topicId: 'tech' })
	await h.show(NEW_POSTS)
	await h.list.reachEnd()
	assert.equal(h.ends.length, 5)
})

test('a list at its end continues with the older Posts stored since, without loading again', async () => {
	const h = endHarness()
	await h.show()
	h.store([dated('c', 10, { read: true }), dated('d', 5, { read: true })])

	await h.list.olderPostsArrived(false)

	assert.deepEqual(h.ids(), ['a', 'b', 'c', 'd'])
	assert.deepEqual(h.calls, ['first', dated('b', 20).pubDate])
	assert.equal(get(h.list).endCursor, dated('d', 5).pubDate)
	assert.equal(get(h.list).loading, false)
	assert.equal(get(h.list).count, 4)
})

test('when the load ends, older Posts that sort between shown rows show in place and the counts are right', async () => {
	const h = endHarness('publication', 2)
	h.store([dated('c', 10), dated('d', 5)])
	await h.show()
	await h.list.loadMore()
	assert.deepEqual(h.ids(), ['a', 'b', 'c', 'd'])
	// Another Source of a Topic stores a Post between b and c.
	h.store([dated('m', 15)])
	await h.list.olderPostsArrived(false)
	assert.deepEqual(h.ids(), ['a', 'b', 'c', 'd'])

	await h.list.olderPostsArrived(true)

	assert.deepEqual(h.ids(), ['a', 'b', 'm', 'c', 'd'])
	assert.equal(get(h.list).count, 5)
	assert.equal(get(h.list).listCount, 5)
	assert.equal(get(h.list).loading, false)
})

test('older Posts that arrive while a page is on its way are listed after it', async () => {
	const h = endHarness('publication', 2)
	h.store([dated('c', 10)])
	await h.show()
	const release = h.hold()
	const more = h.list.loadMore()
	// Stored after the page was read; its event comes while the page is on its way.
	h.store([dated('d', 5)])
	await h.list.olderPostsArrived(true)
	release()
	await more

	assert.deepEqual(h.ids(), ['a', 'b', 'c', 'd'])
})

test('older Posts never fill a list whose first page failed, nor continue a list without an end cursor', async () => {
	const h = endHarness()
	h.failList(true)
	await h.show()
	h.failList(false)
	h.store([dated('c', 10)])
	await h.list.olderPostsArrived(false)
	assert.deepEqual(h.ids(), [])
	assert.ok(get(h.list).error)

	const old = createPostList({
		listPosts: async () => ({
			...firstPage([row('a')]),
			endCursor: undefined as unknown as null,
		}),
		timers: fakeTimers(),
	})
	await old.show({
		userId: 'u',
		view: 'https://example.com/feed',
		filters: filters(),
		kind: 'all',
	})
	await old.olderPostsArrived(false)
	assert.deepEqual(
		get(old).items.map((item) => item.postId),
		['a'],
	)
})

test('in the oldest-first order older Posts sort first, so the list loads again when their load ends', async () => {
	const h = endHarness('publication-asc')
	await h.show()
	await h.list.olderPostsArrived(false)
	assert.deepEqual(h.calls, ['first'])
	await h.list.olderPostsArrived(true)
	assert.deepEqual(h.calls, ['first', 'first'])
})

test('fields the reader changed and rows paged in during a relist stay; everything else takes the server state', async () => {
	const h = endHarness('publication', 2)
	h.store([dated('c', 10), dated('d', 5)])
	await h.show()
	h.store([dated('m', 15)])
	h.edit('b', { title: 'b, archived image ready', read: true })
	const release = h.hold()
	const relisting = h.list.olderPostsArrived(true)
	await h.list.loadMore()
	assert.deepEqual(h.ids(), ['a', 'b', 'm', 'c'])
	const cursor = get(h.list).nextCursor
	h.list.patch('a', { read: true, favoriteAt: '2026-12-08T10:00:00.000Z' })
	release()
	await relisting

	assert.deepEqual(h.ids(), ['a', 'b', 'm', 'c'])
	assert.equal(get(h.list).nextCursor, cursor)
	const [a, b] = get(h.list).items
	assert.equal(a!.read, true)
	assert.equal(a!.favoriteAt, '2026-12-08T10:00:00.000Z')
	assert.equal(b!.title, 'b, archived image ready')
	assert.equal(b!.read, true)
	assert.equal(get(h.list).count, 5)
})

for (const filter of ['unread', 'favorites'] as const)
	test(`with the ${filter} filter, older Posts never show, but the full count follows them when their load ends, even mid-load`, async () => {
		const h = endHarness()
		const shown = filters({ [filter]: true })
		h.edit('a', { favoriteAt: '2026-12-08T10:00:00.000Z' })
		h.edit('b', { favoriteAt: '2026-12-08T10:00:00.000Z' })
		await h.list.show({
			userId: 'u',
			view: h.feed,
			filters: shown,
			kind: 'all',
		})
		h.store([dated('c', 10, { read: true })])
		await h.list.olderPostsArrived(false)
		assert.deepEqual(h.calls, ['first'])
		await h.list.olderPostsArrived(true)
		assert.deepEqual(h.ids(), ['a', 'b'])
		assert.equal(get(h.list).count, 2)
		assert.equal(get(h.list).listCount, 3)

		// The load ends while the list loads again, after it read the counts.
		const release = h.hold()
		const reloading = h.list.reload()
		h.store([dated('d', 5, { read: true })])
		await h.list.olderPostsArrived(true)
		release()
		await reloading
		await new Promise((done) => setTimeout(done, 0))
		assert.equal(get(h.list).listCount, 4)
	})

test('a list too long to list again continues at its end with counts counted once', async () => {
	const h = endHarness('publication', 1)
	h.store(
		Array.from({ length: 22 }, (_, index) =>
			dated(`p${index}`, 19 - index * 0.5),
		),
	)
	await h.show()
	while (get(h.list).nextCursor) await h.list.loadMore()
	assert.equal(get(h.list).items.length, 24)
	h.store([dated('x1', -20), dated('x2', -21), dated('x3', -22)])

	await h.list.olderPostsArrived(true)

	assert.equal(get(h.list).items.length, 25)
	assert.equal(get(h.list).count, 27)
	assert.equal(get(h.list).listCount, 27)
})

test('a long list mid-scroll takes the new counts when its load ends, even if it cannot list again', async () => {
	const h = endHarness('publication', 1)
	h.store(
		Array.from({ length: 30 }, (_, index) =>
			dated(`p${index}`, 19 - index * 0.5),
		),
	)
	await h.show()
	for (let page = 0; page < 22; page++) await h.list.loadMore()
	assert.ok(get(h.list).nextCursor)
	h.store([dated('x1', -20)])

	await h.list.olderPostsArrived(true)

	assert.equal(get(h.list).items.length, 23)
	assert.equal(get(h.list).count, 33)
})

test('when the old last row is gone, a relist takes the whole list as the server has it', async () => {
	const h = endHarness('publication', 2)
	h.store([dated('c', 10), dated('d', 5), dated('e', 3)])
	await h.show()
	await h.list.loadMore()
	assert.deepEqual(h.ids(), ['a', 'b', 'c', 'd'])
	h.remove('d')
	const release = h.hold()
	const relisting = h.list.olderPostsArrived(true)
	await h.list.loadMore()
	assert.deepEqual(h.ids(), ['a', 'b', 'c', 'd', 'e'])
	release()
	await relisting

	assert.deepEqual(h.ids(), ['a', 'b', 'c', 'e'])
	assert.equal(get(h.list).count, 4)
})

test("a change undone during a relist keeps the reader's value over a server copy read in between", async () => {
	const h = endHarness('publication', 2)
	await h.show()
	const release = h.hold()
	const relisting = h.list.olderPostsArrived(true)
	h.list.patch('a', { read: true })
	h.edit('a', { read: true })
	h.list.patch('a', { read: false })
	release()
	await relisting
	assert.equal(get(h.list).items[0]!.read, false)
})

test('a page that fails during a relist can still be tried again', async () => {
	const h = endHarness('publication', 2)
	h.store([dated('c', 10), dated('d', 5), dated('e', 3)])
	await h.show()
	await h.list.loadMore()
	const cursor = get(h.list).nextCursor
	assert.ok(cursor)
	h.remove('d')
	const relisting = h.list.olderPostsArrived(true)
	const release = h.hold()
	const paging = h.list.loadMore()
	await relisting
	h.failList(true)
	release()
	await paging
	assert.ok(get(h.list).moreError)
	assert.equal(get(h.list).nextCursor, cursor)
	h.failList(false)
	await h.list.loadMore({ retry: true })
	assert.equal(get(h.list).moreError, null)
	assert.deepEqual(h.ids(), ['a', 'b', 'c', 'e'])
})

test("a page that fails before a relist reaches the list's end leaves no error to try again", async () => {
	const h = endHarness('publication', 2)
	h.store([dated('c', 10), dated('d', 5), dated('e', 3)])
	await h.show()
	await h.list.loadMore()
	h.remove('e')
	const release = h.hold()
	const relisting = h.list.olderPostsArrived(true)
	h.failList(true)
	await h.list.loadMore()
	assert.ok(get(h.list).moreError)
	h.failList(false)
	release()
	await relisting
	assert.equal(get(h.list).moreError, null)
	assert.equal(get(h.list).nextCursor, null)
	assert.deepEqual(h.ids(), ['a', 'b', 'c', 'd'])
})

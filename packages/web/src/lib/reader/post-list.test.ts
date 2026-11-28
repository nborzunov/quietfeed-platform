import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import type { PostPage, PostSummary } from '../api.ts'
import type { Filters } from './filters.ts'
import {
	createPostList,
	listOrder,
	listQuery,
	NEW_POSTS,
	UNDO_MS,
} from './post-list.ts'

const filters = (patch: Partial<Filters> = {}): Filters => ({
	search: '',
	unread: false,
	favorites: false,
	kind: 'all',
	source: '',
	sort: 'publication',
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
			return { postIds: ['a', 'b'] }
		},
		markPostsUnread: async (_user, postIds) => {
			calls.push(`unread:${postIds.join(',')}`)
			return { postIds }
		},
		toggleRead: async (_user, postId) => {
			calls.push(`toggle:${postId}`)
			return { postId, read: true }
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
		'new::::newest:c1': { posts: [row('b'), row('c')], nextCursor: null },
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
	assert.deepEqual(calls.slice(-1), ['toggle:b'])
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
	assert.equal(calls.filter((call) => call.startsWith('toggle')).length, 0)
	assert.deepEqual(
		get(list).items.map((item) => item.postId),
		['v', 'a'],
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
	assert.ok(calls.includes('toggle:b'))
})

test('Mark all as read sends the cutoff from the first page, and Undo marks exactly those Posts unread', async () => {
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
	assert.deepEqual(get(list).undo, { postIds: ['a', 'b'], paused: false })
	await list.undo()
	assert.deepEqual(calls.slice(-1), ['unread:a,b'])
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
	assert.deepEqual(get(list).items, [], 'New posts drops the Posts it marked')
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

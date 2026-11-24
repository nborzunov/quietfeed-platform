import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import {
	ApiError,
	type DigestDetail,
	type DigestPost,
	type DigestSummary,
} from '../api.ts'
import {
	createDigestHistoryState,
	createDigestState,
	unreadSummary,
	visibleGroups,
} from './state.ts'

function post(postId: string, read: boolean, rssLink = 'feed'): DigestPost {
	return {
		postId,
		rssLink,
		title: `Title ${postId}`,
		link: `https://example.com/${postId}`,
		pubDate: '2026-11-22T10:00:00.000Z',
		content: '',
		contentSnippet: '',
		read,
	}
}

function summary(digestId: string, postCount = 3): DigestSummary {
	return {
		digestId,
		frequency: 'daily',
		periodStart: '2026-11-22T12:00:00.000Z',
		periodEnd: '2026-11-23T12:00:00.000Z',
		createdAt: '2026-11-23T12:02:00.000Z',
		postCount,
	}
}

function detail(): DigestDetail {
	return {
		digest: summary('d1'),
		unreadCount: 2,
		groups: [
			{
				source: { rssLink: 'feed', feedTitle: 'Feed' },
				posts: [post('a', true), post('b', false)],
			},
			{
				source: { rssLink: 'show', feedTitle: 'Show', kind: 'podcast' },
				posts: [post('c', false, 'show')],
			},
		],
	}
}

test('the Unread filter keeps only unread Posts and drops emptied Sources', () => {
	const value = detail()
	assert.deepEqual(
		visibleGroups(value, 'unread').map((group) => [
			group.source.rssLink,
			group.posts.map((item) => item.postId),
		]),
		[
			['feed', ['b']],
			['show', ['c']],
		],
	)
	assert.equal(visibleGroups(value, 'all'), value.groups)
	assert.deepEqual(unreadSummary(value), { unread: 2, total: 3 })
})

test('loading a Digest, then read and collection actions update it in place', async () => {
	const calls: string[] = []
	const digest = createDigestState({
		digestId: 'd1',
		userId: 'u1',
		getDigest: async (id) => {
			calls.push(`get ${id}`)
			return detail()
		},
		toggleRead: async (userId, postId) => {
			calls.push(`read ${userId} ${postId}`)
			return { postId, read: true }
		},
		toggleCollection: async (userId, postId, collection) => {
			calls.push(`${collection} ${userId} ${postId}`)
		},
		now: () => new Date('2026-11-23T13:00:00.000Z'),
	})
	assert.equal(get(digest).status, 'loading')
	await digest.load()
	assert.equal(get(digest).status, 'ready')

	await digest.toggleRead('b')
	let view = get(digest)
	assert.deepEqual(unreadSummary(view.detail!), { unread: 1, total: 3 })
	assert.equal(view.detail!.unreadCount, 1)

	await digest.toggleCollection('c', 'favorite')
	view = get(digest)
	assert.equal(
		view.detail!.groups[1]!.posts[0]!.favoriteAt,
		'2026-11-23T13:00:00.000Z',
	)
	await digest.toggleCollection('c', 'favorite')
	assert.equal(get(digest).detail!.groups[1]!.posts[0]!.favoriteAt, undefined)

	digest.setFilter('unread')
	assert.equal(get(digest).filter, 'unread')
	assert.deepEqual(calls, [
		'get d1',
		'read u1 b',
		'favorite u1 c',
		'favorite u1 c',
	])
})

test('a missing Digest and a failed action are reported, not thrown', async () => {
	const missing = createDigestState({
		digestId: 'nope',
		userId: 'u1',
		getDigest: async () => {
			throw new ApiError('This digest does not exist', 404)
		},
	})
	await missing.load()
	assert.equal(get(missing).status, 'missing')

	const broken = createDigestState({
		digestId: 'd1',
		userId: 'u1',
		getDigest: async () => {
			throw new ApiError('The API failed', 500)
		},
	})
	await broken.load()
	assert.equal(get(broken).status, 'error')
	assert.equal(get(broken).message, 'The API failed')

	const failing = createDigestState({
		digestId: 'd1',
		userId: 'u1',
		getDigest: async () => detail(),
		toggleRead: async () => {
			throw new ApiError('This post is not in your feed', 404)
		},
	})
	await failing.load()
	await failing.toggleRead('b')
	assert.equal(get(failing).message, 'This post is not in your feed')
	assert.equal(get(failing).busy, false)
	assert.deepEqual(unreadSummary(get(failing).detail!), { unread: 2, total: 3 })
})

test('history loads newest first and appends older pages once', async () => {
	const pages: Record<
		string,
		{ digests: DigestSummary[]; nextCursor: string | null }
	> = {
		first: { digests: [summary('d3'), summary('d2')], nextCursor: 'c1' },
		c1: { digests: [summary('d1')], nextCursor: null },
	}
	const cursors: (string | undefined)[] = []
	const history = createDigestHistoryState({
		listDigests: async (page) => {
			cursors.push(page?.cursor)
			return pages[page?.cursor ?? 'first']!
		},
	})
	await history.load()
	assert.deepEqual(
		get(history).digests.map((item) => item.digestId),
		['d3', 'd2'],
	)
	assert.equal(get(history).nextCursor, 'c1')
	await Promise.all([history.loadMore(), history.loadMore()])
	assert.deepEqual(
		get(history).digests.map((item) => item.digestId),
		['d3', 'd2', 'd1'],
	)
	assert.equal(get(history).nextCursor, null)
	await history.loadMore()
	assert.deepEqual(cursors, [undefined, 'c1'])
})

test('a failed history load can be retried', async () => {
	let fail = true
	const history = createDigestHistoryState({
		listDigests: async () => {
			if (fail) throw new ApiError('The API is not running', 0)
			return { digests: [], nextCursor: null }
		},
	})
	await history.load()
	assert.equal(get(history).status, 'error')
	fail = false
	await history.load()
	assert.equal(get(history).status, 'ready')
	assert.deepEqual(get(history).digests, [])
})

test('a Digest follows read, Favorite and Later changes from other tabs, and reloads on the polling fallback', async () => {
	const handlers: Array<(payload: never) => void> = []
	const refetchers: Array<() => unknown> = []
	let loads = 0
	const state = createDigestState({
		digestId: 'd1',
		userId: 'u1',
		getDigest: async () => {
			loads += 1
			return detail()
		},
		realtime: {
			on: (_name, handler) => {
				handlers.push(handler as (payload: never) => void)
				return () => {}
			},
			onRefetch: (handler) => {
				refetchers.push(handler)
				return () => {}
			},
		},
	})
	await state.load()
	state.listen()
	handlers[0]!({
		userId: 'u1',
		postId: 'b',
		rssLink: 'feed',
		read: true,
		favoriteAt: '2026-11-24T10:00:00.000Z',
		laterAt: null,
	} as never)
	const value = get(state).detail!
	assert.equal(value.unreadCount, 1)
	assert.equal(
		value.groups[0]!.posts[1]!.favoriteAt,
		'2026-11-24T10:00:00.000Z',
	)
	await refetchers[0]!()
	assert.equal(loads, 2)
	assert.equal(get(state).detail!.unreadCount, 2)
})

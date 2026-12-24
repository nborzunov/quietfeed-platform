import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import { ApiError, type PostSummary, type SearchRequest } from '../api.ts'
import { createSearchResults } from './results.ts'

const post = (postId: string): PostSummary => ({
	postId,
	rssLink: 'https://a.example/feed',
	title: postId,
	link: `https://a.example/${postId}`,
	pubDate: '',
	contentSnippet: '',
	read: false,
	canSubscribe: false,
	subscribed: true,
})
const page = (
	ids: string[],
	extra: { nextCursor?: string; count?: number; approximate?: boolean } = {},
) => ({
	results: ids.map((id) => ({
		post: post(id),
		title: [{ text: id, hit: true }],
		excerpt: [],
	})),
	nextCursor: extra.nextCursor ?? null,
	count: extra.count ?? ids.length,
	approximate: extra.approximate ?? false,
})

/** Search requests, answered by the test one by one. */
function setup() {
	type Answer = ReturnType<typeof page>
	const asked: {
		request: SearchRequest
		signal?: AbortSignal
		answer: (value: Answer) => Promise<void>
		fail: (error: unknown) => Promise<void>
	}[] = []
	const settled = () => new Promise<void>((resolve) => setImmediate(resolve))
	const results = createSearchResults({
		limit: 2,
		search: (request, options) =>
			new Promise((resolve, reject) => {
				asked.push({
					request,
					signal: options?.signal,
					answer: (value) => (resolve(value), settled()),
					fail: (error) => (reject(error), settled()),
				})
			}),
	})
	const ids = () => get(results).results.map(({ post }) => post.postId)
	return { results, asked, ids }
}

test('a search shows its results; the earlier ones stay until the answer', async () => {
	const { results, asked, ids } = setup()
	results.show({ q: 'bat' })
	assert.deepEqual(asked[0]!.request, { q: 'bat', limit: 2 })
	assert.equal(get(results).loading, true)
	assert.equal(get(results).answered, null)
	await asked[0]!.answer(page(['a', 'b'], { count: 7 }))
	assert.deepEqual(ids(), ['a', 'b'])
	assert.equal(get(results).count, 7)

	results.show({ q: 'batt', kind: 'video' })
	assert.deepEqual(ids(), ['a', 'b'])
	assert.equal(get(results).answered?.q, 'bat')
	await asked[1]!.answer(page(['c'], { approximate: true }))
	assert.deepEqual(ids(), ['c'])
	assert.equal(get(results).approximate, true)
	assert.equal(get(results).answered?.q, 'batt')
})

test('a newer search cancels the older one, whose late answer is dropped', async () => {
	const { results, asked, ids } = setup()
	results.show({ q: 'old' })
	results.show({ q: 'new' })
	assert.equal(asked[0]!.signal?.aborted, true)
	await asked[1]!.answer(page(['new']))
	await asked[0]!.answer(page(['old']))
	assert.deepEqual(ids(), ['new'])
	// The cancelled request's own failure says nothing either.
	results.show({ q: 'third' })
	results.show({ q: 'fourth' })
	await asked[2]!.fail(new ApiError(0, 'unreachable'))
	assert.equal(get(results).error, null)
	assert.equal(get(results).loading, true)
})

test('the same search is not asked twice; blank words ask nothing and clear', async () => {
	const { results, asked, ids } = setup()
	results.show({ q: 'a' })
	results.show({ q: 'a' })
	assert.equal(asked.length, 1)
	await asked[0]!.answer(page(['a']))
	results.show({ q: 'a' })
	assert.equal(asked.length, 1)
	results.show({ q: '  ' })
	assert.equal(asked.length, 1)
	assert.deepEqual(ids(), [])
	assert.equal(get(results).answered, null)
})

test('an outage is told from other failures, and Try again recovers', async () => {
	const { results, asked, ids } = setup()
	results.show({ q: 'a' })
	await asked[0]!.fail(new ApiError(503, 'search-unavailable'))
	assert.equal(get(results).error?.down, true)
	results.retry()
	assert.equal(get(results).loading, true)
	await asked[1]!.answer(page(['a']))
	assert.equal(get(results).error, null)
	assert.deepEqual(ids(), ['a'])

	results.show({ q: 'b' })
	const limited = new ApiError(429, 'rate-limited', 30)
	await asked[2]!.fail(limited)
	assert.deepEqual(get(results).error, {
		down: false,
		message: limited.message,
	})
	assert.deepEqual(ids(), [])
})

test('more results follow, without repeats; a failed page keeps what is there', async () => {
	const { results, asked, ids } = setup()
	results.show({ q: 'a', order: 'newest' })
	await asked[0]!.answer(page(['a', 'b'], { nextCursor: 'c1', count: 4 }))
	results.loadMore()
	results.loadMore()
	assert.equal(asked.length, 2)
	assert.deepEqual(asked[1]!.request, {
		q: 'a',
		order: 'newest',
		limit: 2,
		cursor: 'c1',
	})
	await asked[1]!.fail(new ApiError(500))
	assert.deepEqual(ids(), ['a', 'b'])
	assert.ok(get(results).moreError)
	// Scrolling never retries by itself.
	results.loadMore()
	assert.equal(asked.length, 2)
	results.loadMore({ retry: true })
	await asked[2]!.answer(page(['b', 'c'], { count: 4 }))
	assert.deepEqual(ids(), ['a', 'b', 'c'])
	assert.equal(get(results).moreError, null)
	results.loadMore()
	assert.equal(asked.length, 3)
})

test('when the setting changed between pages, the search starts over', async () => {
	const { results, asked, ids } = setup()
	results.show({ q: 'a' })
	await asked[0]!.answer(page(['a', 'b'], { nextCursor: 'c1' }))
	results.loadMore()
	await asked[1]!.fail(new ApiError(400, 'invalid-cursor'))
	assert.deepEqual(asked[2]!.request, { q: 'a', limit: 2 })
	await asked[2]!.answer(page(['b']))
	assert.deepEqual(ids(), ['b'])
	assert.equal(get(results).moreError, null)
})

test('a Post read or marked meanwhile changes in place', async () => {
	const { results, asked } = setup()
	results.show({ q: 'a' })
	await asked[0]!.answer(page(['a', 'b']))
	results.patch('a', { read: true, favoriteAt: '2026-12-24T00:00:00Z' })
	const [first, second] = get(results).results
	assert.equal(first!.post.read, true)
	assert.ok(first!.post.favoriteAt)
	assert.equal(second!.post.read, false)
	results.patch('a', { favoriteAt: undefined })
	assert.equal('favoriteAt' in get(results).results[0]!.post, false)
})

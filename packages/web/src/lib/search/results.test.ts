import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { get } from 'svelte/store'
import { ApiError, type PostSummary, type SearchRequest } from '../api.ts'
import { createSearchResults, REFRESH_RETRY_MS } from './results.ts'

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
	/** Questions which of some Posts are unread. */
	const states: {
		postIds: string[]
		answer: (unread: string[]) => Promise<void>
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
		unreadAmong: (postIds) =>
			new Promise((resolve, reject) => {
				states.push({
					postIds,
					answer: (unread) => (resolve(unread), settled()),
					fail: (error) => (reject(error), settled()),
				})
			}),
	})
	const ids = () => get(results).results.map(({ post }) => post.postId)
	return { results, asked, states, ids }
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

/** Two pages of results, and how to see which are read. */
async function loadedPages() {
	const world = setup()
	const { results, asked } = world
	results.show({ q: 'bat' })
	await asked[0]!.answer(page(['a', 'b'], { nextCursor: '2' }))
	void results.loadMore()
	await asked[1]!.answer(page(['c', 'd'], { nextCursor: '4' }))
	const read = () =>
		get(results)
			.results.filter(({ post }) => post.read)
			.map(({ post }) => post.postId)
	return { ...world, read }
}

test('a refresh asks which of the shown Posts are unread, and never searches again', async () => {
	const { results, asked, states, ids, read } = await loadedPages()
	void results.refresh()
	assert.deepEqual(states[0]!.postIds, ['a', 'b', 'c', 'd'])
	await states[0]!.answer(['b'])
	assert.deepEqual(read(), ['a', 'c', 'd'])
	assert.deepEqual(ids(), ['a', 'b', 'c', 'd'])
	assert.equal(asked.length, 2)
})

test('a second change during a refresh asks again, so the last one wins', async () => {
	const { results, states, read } = await loadedPages()
	void results.refresh()
	void results.refresh()
	assert.equal(states.length, 1)
	await states[0]!.answer([])
	await states[1]!.answer(['a', 'b', 'c', 'd'])
	assert.deepEqual(read(), [])
	assert.equal(states.length, 2)
})

test('a page asked for before the change is refreshed too', async () => {
	const { results, asked, states, read } = await loadedPages()
	void results.loadMore()
	void results.refresh()
	await states[0]!.answer([])
	await asked[2]!.answer(page(['e']))
	assert.deepEqual(states[1]!.postIds, ['a', 'b', 'c', 'd', 'e'])
	await states[1]!.answer([])
	assert.deepEqual(read(), ['a', 'b', 'c', 'd', 'e'])
})

test('a search asked for before the change is refreshed once it answers', async () => {
	const { results, asked, states, read } = await loadedPages()
	results.show({ q: 'batt' })
	void results.refresh()
	await asked[2]!.answer(page(['x', 'y']))
	await states.at(-1)!.answer(['y'])
	assert.deepEqual(states.at(-1)!.postIds, ['x', 'y'])
	assert.deepEqual(read(), ['x'])
	assert.equal(asked.length, 3)
})

test('states of results replaced meanwhile are dropped', async () => {
	const { results, asked, states, read } = await loadedPages()
	void results.refresh()
	results.show({ q: 'batt' })
	await asked[2]!.answer(page(['a', 'x']))
	await states[0]!.answer([])
	assert.deepEqual(read(), [])
})

test('a refresh takes only the read state, and not over a newer one', async () => {
	const { results, states, read } = await loadedPages()
	void results.refresh()
	results.patch('a', { playback: { position: 5, duration: 10 } })
	results.patch('b', { read: false })
	await states[0]!.answer([])
	assert.deepEqual(read(), ['a', 'c', 'd'])
	assert.equal(get(results).results[0]!.post.playback?.position, 5)
})

const down = () => new ApiError(503, 'unavailable')
/** Lets a failed refresh try again. */
async function later() {
	mock.timers.tick(REFRESH_RETRY_MS)
	await new Promise((done) => setImmediate(done))
}

test('a failed refresh is quiet and tries again', async (t) => {
	mock.timers.enable({ apis: ['setTimeout'] })
	t.after(() => mock.timers.reset())
	const { results, states, read } = await loadedPages()
	void results.refresh()
	await states[0]!.fail(down())
	assert.deepEqual(read(), [])
	assert.equal(get(results).error, null)
	await later()
	await states[1]!.answer([])
	assert.deepEqual(read(), ['a', 'b', 'c', 'd'])
})

test('a refresh that keeps failing stops after three attempts', async (t) => {
	mock.timers.enable({ apis: ['setTimeout'] })
	t.after(() => mock.timers.reset())
	const { results, states } = await loadedPages()
	void results.refresh()
	for (let attempt = 0; attempt < 3; attempt++) {
		await states[attempt]!.fail(down())
		await later()
	}
	assert.equal(states.length, 3)
})

test('a change that comes while refreshes fail gets its own attempts', async (t) => {
	mock.timers.enable({ apis: ['setTimeout'] })
	t.after(() => mock.timers.reset())
	const { results, states, read } = await loadedPages()
	void results.refresh()
	await states[0]!.fail(down())
	await later()
	await states[1]!.fail(down())
	await later()
	void results.refresh()
	await states[2]!.fail(down())
	await later()
	await states[3]!.answer([])
	assert.deepEqual(read(), ['a', 'b', 'c', 'd'])
})

test('a change that comes between two failed attempts gets its own attempts', async (t) => {
	mock.timers.enable({ apis: ['setTimeout'] })
	t.after(() => mock.timers.reset())
	const { results, states, read } = await loadedPages()
	void results.refresh()
	await states[0]!.fail(down())
	await later()
	await states[1]!.fail(down())
	void results.refresh()
	await later()
	await states[2]!.fail(down())
	await later()
	await states[3]!.fail(down())
	await later()
	await states[4]!.answer([])
	assert.deepEqual(read(), ['a', 'b', 'c', 'd'])
})

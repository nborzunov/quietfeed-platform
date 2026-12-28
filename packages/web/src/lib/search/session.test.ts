import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'
import { get } from 'svelte/store'
import type {
	OpenedPost,
	PostSummary,
	SearchRequest,
	TimelineFeed,
} from '../api.ts'
import { createRealtime } from '../realtime/state.ts'
import type { RealtimeEventName, RealtimeEvents } from '../realtime/events.ts'
import { applyLiveItems } from '../reader/live.ts'
import { latestOpenedPost } from '../reader/session.ts'
import { unreadTotal } from '../reader/unread.ts'
import { toasts } from '../toasts/toasts.ts'
import { searchPlace, TYPING_PAUSE_MS } from './place.ts'
import {
	createSearchSession,
	followedPlace,
	withOpenChange,
	type SearchPage,
} from './session.ts'

/*
 * The real modules, connected as the page connects them. Only the outer seams
 * are fake: the API (`fetch`), the event stream, browser history and timers.
 */

const news = 'https://news.example/feed'
const video = 'https://www.youtube.com/channel/one'

let posts: PostSummary[]
let searches: SearchRequest[]
let requests: string[]
let fails: Set<string>
/** Requests whose answers wait until the test releases them. */
let held: Map<string, Promise<void>>
function holdAnswer(route: string) {
	let release = () => {}
	held.set(route, new Promise((done) => (release = done)))
	return async () => {
		release()
		await settle()
	}
}
/** Posts the search doesn't find. */
let unmatched: Set<string>
/** Results per answer; the cursor is where the next page starts. */
let pageSize: number

function post(postId: string, patch: Partial<PostSummary> = {}): PostSummary {
	return {
		postId,
		rssLink: news,
		title: postId,
		link: `https://posts.example/${postId}`,
		pubDate: '',
		contentSnippet: '',
		read: false,
		canSubscribe: false,
		subscribed: true,
		kind: 'posts',
		...patch,
	}
}

function answer(
	route: string,
	body: Record<string, never>,
	asked: string | null,
) {
	const change = (patch: Partial<PostSummary>) => {
		posts = posts.map((p) =>
			p.postId === body.postId ? { ...p, ...patch } : p,
		)
	}
	const found = posts.find((p) => p.postId === body.postId)
	switch (route) {
		case 'POST /search/posts': {
			const from = Number(body.cursor ?? 0)
			searches.push(body as unknown as SearchRequest)
			return {
				ok: true,
				results: posts
					.filter(({ postId }) => !unmatched.has(postId))
					.slice(from, from + pageSize)
					.map((post) => ({ post, title: [], excerpt: [] })),
				nextCursor:
					from + pageSize < posts.length ? String(from + pageSize) : null,
				count: posts.length,
				approximate: false,
			}
		}
		case 'POST /feed/items/read': {
			const read = 'read' in body ? body.read : !found!.read
			change({ read })
			return { postId: body.postId, read }
		}
		case 'POST /feed/items/playback': {
			const playback = { position: body.position, duration: body.duration }
			const finished = playback.position / playback.duration >= 0.9
			change({ playback, ...(finished ? { read: true } : {}) })
			return { postId: body.postId, finished, playback }
		}
		case 'GET /feed/post':
			return { post: { ...posts.find((p) => p.postId === asked), content: '' } }
		case 'POST /feed/items/later': {
			change({ laterAt: '2026-12-24T09:00:00.000Z' })
			return { postId: body.postId, laterAt: '2026-12-24T09:00:00.000Z' }
		}
		case 'POST /feed/posts/unread-among': {
			const asked = body.postIds as string[]
			return {
				ok: true,
				unread: posts
					.filter((p) => !p.read && asked.includes(p.postId))
					.map((p) => p.postId),
			}
		}
		case 'GET /feed/unread-total':
			return { unreadTotal: posts.filter((p) => !p.read).length }
		case 'POST /notifications/read-by-post':
			return { marked: 0, unreadCount: 0 }
	}
	throw new Error(`The fake API has no ${route}`)
}

async function settle() {
	for (let turn = 0; turn < 20; turn++)
		await new Promise((done) => setImmediate(done))
}

beforeEach(() => {
	mock.restoreAll()
	mock.timers.reset()
	mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
	posts = [post('a'), post('b')]
	searches = []
	requests = []
	fails = new Set()
	held = new Map()
	unmatched = new Set()
	pageSize = 50
	mock.method(
		globalThis,
		'fetch',
		async (input: string | URL | Request, init?: RequestInit) => {
			const url = new URL(String(input), 'https://app.test')
			const path = url.pathname.replace(/^\/api/, '')
			const route = `${init?.method ?? 'GET'} ${path}`
			requests.push(route)
			if (fails.has(route))
				return Response.json({ error: 'unavailable' }, { status: 503 })
			const body = answer(
				route,
				init?.body ? JSON.parse(String(init.body)) : {},
				url.searchParams.get('postId'),
			)
			await held.get(route)
			return Response.json(body)
		},
	)
	const saved = new Map<string, string>()
	Object.defineProperty(globalThis, 'localStorage', {
		configurable: true,
		value: {
			getItem: (key: string) => saved.get(key) ?? null,
			setItem: (key: string, value: string) => void saved.set(key, value),
		},
	})
	for (const toast of get(toasts)) toasts.dismiss(toast.id)
	unreadTotal.stop()
	unreadTotal.start('reader-1')
})

/** The search page at an address, with the browser's history behind it. */
async function openSearch(href: string) {
	const listeners = new Map<string, (event: MessageEvent) => void>()
	const realtime = createRealtime({
		open: () => ({
			addEventListener: (type, listener) => void listeners.set(type, listener),
			onerror: null,
			close: () => {},
		}),
		onFocus: () => () => {},
	})
	realtime.connect()
	const history = [href]
	/** Holds the next navigation back, as loading a Post does. */
	let gate: Promise<void> | null = null
	let latest = 0
	/** A navigation is loading. */
	let loading = false
	/** Runs after a reload read the data, before it finished. */
	let duringReload: (() => Promise<void>) | undefined
	let userId = 'reader-1'
	let data: SearchPage
	const feeds = [
		{ rssLink: news, kind: 'posts' },
		{ rssLink: video, kind: 'video' },
	] as TimelineFeed[]
	function load() {
		const url = new URL(history.at(-1)!, 'https://app.test')
		const place = followedPlace(searchPlace(url), feeds)
		const found = posts.find((p) => p.postId === place.post)
		data = {
			account: {
				id: userId,
				email: 'reader@example.com',
				searchEnabled: true,
				searchText: true,
			},
			place,
			feeds,
			openedPost: found ? ({ ...found, content: '' } as OpenedPost) : null,
		}
	}
	/** The open Post as the page first renders it, before the arrival is reported. */
	let firstRendered: OpenedPost | null = null
	async function land() {
		load()
		firstRendered = withOpenChange(data.openedPost, get(session.openChange))
		session.arrived()
		await settle()
	}
	const back = async () => {
		session.wentBack()
		// Like a newer navigation, it cancels one that is still loading.
		latest += 1
		if (!loading) session.leaving(Promise.resolve())
		loading = true
		const waiting = gate
		gate = null
		if (waiting) await waiting
		history.pop()
		loading = false
		await land()
	}
	/** Like the router: a newer navigation cancels one that is still loading. */
	const go = async (to: string, replace: boolean) => {
		const mine = ++latest
		let finish = () => {}
		let abort = () => {}
		const done = new Promise<void>((resolve, reject) => {
			finish = resolve
			abort = () => reject(new Error('aborted'))
		})
		// The router reports no navigation that starts during another.
		if (loading) void done.catch(() => {})
		else session.leaving(done)
		loading = true
		const waiting = gate
		gate = null
		if (waiting) await waiting
		if (mine !== latest) return abort()
		if (replace) history.pop()
		history.push(to)
		loading = false
		await land()
		finish()
	}
	load()
	const session = createSearchSession(() => data, {
		navigate: (to, { replace }) => go(to, replace),
		back: () => void back(),
		reloadPage: async () => {
			load()
			await duringReload?.()
		},
		isLoading: () => loading,
		realtime,
	})
	const stop = session.connect()
	await land()
	const rows = () =>
		applyLiveItems(
			get(session.results).results.map(({ post }) => post),
			get(session.live),
		)
	return {
		session,
		history,
		back,
		duringReload: (work: () => Promise<void>) => void (duringReload = work),
		/** A click on a result's link. */
		follow: (to: string) => go(to, false),
		/** The next navigation waits until the returned function is called. */
		hold: () => {
			let release = () => {}
			gate = new Promise((done) => (release = done))
			return async () => {
				release()
				await settle()
			}
		},
		firstRendered: () => firstRendered,
		/** The open Post as the page shows it. */
		openPost: () =>
			latestOpenedPost(
				{
					openedPost: withOpenChange(data.openedPost, get(session.openChange)),
					post: data.place.post,
				},
				rows(),
				get(session.live),
			),
		stop,
		row: (id: string) => rows().find((p) => p.postId === id)!,
		ids: () => rows().map((p) => p.postId),
		pause: async () => {
			mock.timers.tick(TYPING_PAUSE_MS)
			await settle()
		},
		signInAs: async (id: string) => {
			userId = id
			await land()
		},
		/** Another tab signed in: the page's data loads again, without a navigation. */
		accountChanged: async (id: string) => {
			userId = id
			load()
			session.received()
			await settle()
		},
		async push<N extends RealtimeEventName>(name: N, event: RealtimeEvents[N]) {
			listeners.get(name)!({
				data: JSON.stringify(event),
				lastEventId: '',
			} as MessageEvent)
			await settle()
		},
	}
}

test('typing searches after a pause and replaces the address', async () => {
	const page = await openSearch('/search')
	assert.equal(searches.length, 0)
	page.session.type('bat')
	page.session.type('battery')
	await settle()
	assert.deepEqual(page.history, ['/search'])
	await page.pause()
	assert.deepEqual(page.history, ['/search?q=battery'])
	assert.deepEqual(searches, [{ q: 'battery', limit: 50 }])
	assert.deepEqual(page.ids(), ['a', 'b'])

	// Clearing doesn't wait, and Enter doesn't either.
	page.session.type('')
	await settle()
	assert.deepEqual(page.history, ['/search'])
	assert.deepEqual(page.ids(), [])
	page.session.type('cat')
	page.session.submit()
	await settle()
	assert.deepEqual(page.history, ['/search?q=cat'])
	await page.pause()
	assert.equal(searches.length, 2)
})

test('words typed while the address catches up are kept', async () => {
	const page = await openSearch('/search')
	page.session.type('bat')
	mock.timers.tick(TYPING_PAUSE_MS)
	page.session.type('battery')
	await settle()
	assert.equal(get(page.session.typed), 'battery')
	await page.pause()
	assert.equal(searches.at(-1)!.q, 'battery')
})

test('a paste longer than the API takes is cut', async () => {
	const page = await openSearch('/search')
	page.session.type('x'.repeat(900))
	await page.pause()
	assert.equal(searches[0]!.q.length, 500)
})

test('filters and the order join the search; a Kind drops a Source of another Kind', async () => {
	const page = await openSearch('/search?q=a')
	page.session.setSource(news)
	await settle()
	page.session.setSort('newest')
	await settle()
	assert.deepEqual(searches.at(-1), {
		q: 'a',
		source: news,
		order: 'newest',
		limit: 50,
	})
	page.session.setKind('video')
	await settle()
	assert.deepEqual(searches.at(-1), {
		q: 'a',
		kind: 'video',
		order: 'newest',
		limit: 50,
	})
	page.session.setKind('all')
	await settle()
	page.session.setSource(video)
	await settle()
	page.session.setKind('video')
	await settle()
	assert.equal(searches.at(-1)!.source, video)
	page.session.clearFilters()
	await settle()
	assert.deepEqual(searches.at(-1), { q: 'a', order: 'newest', limit: 50 })
	assert.equal(page.history.length, 1)
})

test('a Source the reader does not follow means every Source', async () => {
	await openSearch('/search?q=a&source=r_unknown')
	await openSearch('/search?q=a&source=https%3A%2F%2Fother.example%2Ffeed')
	assert.deepEqual(searches, [
		{ q: 'a', limit: 50 },
		{ q: 'a', limit: 50 },
	])
})

test('the first Post adds a history entry, the next replaces it, and closing goes back', async () => {
	const page = await openSearch('/search?q=a')
	page.session.openPost('a')
	await settle()
	page.session.openPost('b')
	await settle()
	assert.deepEqual(page.history, ['/search?q=a', '/search?q=a&post=b'])
	page.session.closePost()
	await settle()
	assert.deepEqual(page.history, ['/search?q=a'])
	assert.equal(searches.length, 1)

	// Opened from a link: there are no results behind it to go back to.
	const linked = await openSearch('/search?q=a&post=a')
	linked.session.closePost()
	await settle()
	assert.deepEqual(linked.history, ['/search?q=a'])
})

test('closing the Post keeps words typed and filters chosen beside it', async () => {
	const page = await openSearch('/search?q=battery')
	page.session.openPost('a')
	await settle()
	page.session.type('solar')
	await page.pause()
	page.session.setSort('newest')
	await settle()
	page.session.closePost()
	await settle()
	assert.equal(page.history.at(-1), '/search?q=solar&sort=newest')
	assert.equal(get(page.session.typed), 'solar')
	assert.equal(searches.at(-1)!.q, 'solar')
})

test('a Post chosen right after typing opens, and the words follow', async () => {
	const page = await openSearch('/search?q=bat')
	page.session.type('batt')
	const loaded = page.hold()
	void page.follow('/search?q=bat&post=a')
	await page.pause()
	await loaded()
	assert.equal(page.history.at(-1), '/search?q=batt&post=a')
	assert.equal(page.openPost()?.postId, 'a')
	assert.equal(searches.at(-1)!.q, 'batt')
})

test('Back brings the earlier words to the field', async () => {
	const page = await openSearch('/search?q=a')
	page.session.openPost('a')
	await settle()
	page.session.type('other')
	await page.pause()
	assert.equal(get(page.session.typed), 'other')
	page.session.type('unfinished')
	await page.back()
	assert.equal(get(page.session.typed), 'a')
	await page.pause()
	assert.deepEqual(page.history, ['/search?q=a'])
})

test('leaving an article reads it; it stays listed and the badge drops', async () => {
	const page = await openSearch('/search?q=a')
	assert.equal(get(unreadTotal), 2)
	page.session.openPost('a')
	await settle()
	assert.equal(page.row('a').read, false)
	page.session.closePost()
	await settle()
	assert.equal(page.row('a').read, true)
	assert.deepEqual(page.ids(), ['a', 'b'])
	assert.equal(get(unreadTotal), 1)
})

test('an article marked unread by hand, or a video, is not read by leaving', async () => {
	posts = [post('a', { read: true }), post('v', { kind: 'video' })]
	const page = await openSearch('/search?q=a')
	page.session.openPost('a')
	await settle()
	await page.session.reader.toggleRead('a')
	page.session.openPost('v')
	await settle()
	page.session.closePost()
	await settle()
	assert.equal(page.row('a').read, false)
	assert.equal(page.row('v').read, false)
	assert.equal(requests.filter((r) => r === 'POST /feed/items/read').length, 1)
})

test('a video near its end becomes read', async () => {
	posts = [post('v', { kind: 'video' })]
	const page = await openSearch('/search?q=a')
	page.session.openPost('v')
	await settle()
	page.session.playback.report(
		{ position: 90, duration: 100, playing: true },
		'v',
	)
	page.session.playback.report(
		{ position: 95, duration: 100, playing: false },
		'v',
	)
	await settle()
	assert.equal(page.row('v').read, true)
	assert.equal(get(unreadTotal), 0)
})

test('a failed read says so and leaves the Post unread', async () => {
	const page = await openSearch('/search?q=a&post=a')
	fails.add('POST /feed/items/read')
	page.session.closePost()
	await settle()
	assert.equal(page.row('a').read, false)
	assert.equal(get(toasts).length, 1)
})

test('changes from other tabs show, and a later change here wins over them', async () => {
	const page = await openSearch('/search?q=a')
	await page.push('userPost.changed', {
		postId: 'a',
		rssLink: news,
		read: true,
		favoriteAt: null,
		laterAt: null,
	} as RealtimeEvents['userPost.changed'])
	assert.equal(page.row('a').read, true)
	posts = [post('a', { read: true }), post('b')]
	await page.session.reader.toggleRead('a')
	assert.equal(page.row('a').read, false)
})

test('another account never sees the results of the one before', async () => {
	const page = await openSearch('/search?q=a')
	posts = [post('theirs')]
	await page.signInAs('reader-2')
	assert.deepEqual(page.ids(), ['theirs'])
})

test('another tab signing in replaces the results without a navigation', async () => {
	const page = await openSearch('/search?q=a&post=a')
	posts = [post('theirs')]
	await page.accountChanged('reader-2')
	assert.deepEqual(page.ids(), ['theirs'])
	// The Post the earlier reader had open is not read for this one.
	assert.ok(!requests.includes('POST /feed/items/read'))
})

test('a Post that loads after Try again counts as opened', async () => {
	const page = await openSearch('/search?q=a')
	const found = posts
	posts = []
	page.session.openPost('a')
	await settle()
	assert.equal(page.openPost(), null)
	posts = found
	await page.session.reader.retryPosts()
	await settle()
	page.session.closePost()
	await settle()
	assert.ok(requests.includes('POST /feed/items/read'))
	assert.equal(get(unreadTotal), 1)
})

test('a reload that fails to load the open Post does not leave it', async () => {
	const page = await openSearch('/search?q=a&post=a')
	const found = posts
	posts = []
	await page.session.reader.retryPosts()
	await settle()
	posts = found
	assert.ok(!requests.includes('POST /feed/items/read'))
})

test('the open Post stays current when it is not among the results', async () => {
	posts = [post('v', { kind: 'video' }), post('b')]
	const page = await openSearch('/search?q=a')
	page.session.openPost('v')
	await settle()
	unmatched.add('v')
	page.session.type('other')
	await page.pause()
	assert.deepEqual(page.ids(), ['b'])
	await page.push('userPost.changed', {
		postId: 'v',
		rssLink: news,
		read: false,
		favoriteAt: '2026-12-24T10:00:00.000Z',
		laterAt: null,
	} as RealtimeEvents['userPost.changed'])
	page.session.playback.report(
		{ position: 90, duration: 100, playing: true },
		'v',
	)
	page.session.playback.report(
		{ position: 95, duration: 100, playing: false },
		'v',
	)
	await settle()
	assert.equal(page.openPost()?.read, true)
	assert.equal(page.openPost()?.favoriteAt, '2026-12-24T10:00:00.000Z')
})

test('a Post never starts with what changed on the one before', async () => {
	posts = [post('v', { kind: 'video' }), post('w', { kind: 'video' })]
	const page = await openSearch('/search?q=a')
	page.session.openPost('v')
	await settle()
	page.session.playback.report(
		{ position: 10, duration: 100, playing: true },
		'v',
	)
	page.session.playback.report(
		{ position: 20, duration: 100, playing: false },
		'v',
	)
	await settle()
	page.session.openPost('w')
	await settle()
	assert.equal(page.firstRendered()?.postId, 'w')
	assert.equal(page.firstRendered()?.playback, undefined)
})

test('filters and Enter wait for a Post that is still loading', async () => {
	const page = await openSearch('/search?q=bat')
	const loaded = page.hold()
	void page.follow('/search?q=bat&post=a')
	page.session.setSort('newest')
	page.session.type('batt')
	page.session.submit()
	await settle()
	await loaded()
	assert.equal(page.history.at(-1), '/search?q=batt&sort=newest&post=a')
	assert.equal(page.openPost()?.postId, 'a')
})

test('a navigation that fails holds nothing back', async () => {
	const page = await openSearch('/search?q=bat')
	page.session.leaving(Promise.reject(new Error('offline')))
	page.session.setSort('newest')
	await settle()
	assert.equal(page.history.at(-1), '/search?q=bat&sort=newest')
})

test('a change that arrives while the page reloads is kept on the open Post', async () => {
	const page = await openSearch('/search?q=a')
	page.session.openPost('a')
	await settle()
	unmatched.add('a')
	page.session.results.retry()
	await settle()
	page.duringReload(() =>
		page.push('userPost.changed', {
			postId: 'a',
			rssLink: news,
			read: false,
			favoriteAt: '2026-12-24T10:00:00.000Z',
			laterAt: null,
		} as RealtimeEvents['userPost.changed']),
	)
	await page.session.reader.retryPosts()
	await settle()
	assert.equal(page.openPost()?.favoriteAt, '2026-12-24T10:00:00.000Z')
})

test('Mark all as read elsewhere reaches an open Post outside the results', async () => {
	const page = await openSearch('/search?q=a')
	page.session.openPost('a')
	await settle()
	unmatched.add('a')
	page.session.results.retry()
	await settle()
	posts = posts.map((p) => ({ ...p, read: true }))
	await page.push('userPosts.readChanged', readAll(news))
	assert.equal(page.openPost()?.read, true)
})

test('a second Post chosen while the first loads still opens after a filter', async () => {
	const page = await openSearch('/search?q=bat')
	const firstLoaded = page.hold()
	void page.follow('/search?q=bat&post=a')
	const secondLoaded = page.hold()
	void page.follow('/search?q=bat&post=b')
	page.session.setSort('newest')
	await firstLoaded()
	await secondLoaded()
	assert.equal(page.history.at(-1), '/search?q=bat&sort=newest&post=b')
	assert.equal(page.openPost()?.postId, 'b')
})

test('a change saved during a reload stays with its Post', async () => {
	posts = [post('v', { kind: 'video' }), post('b', { kind: 'video' })]
	const page = await openSearch('/search?q=a')
	page.session.openPost('v')
	await settle()
	page.duringReload(async () => {
		for (const [position, playing] of [
			[10, true],
			[20, false],
		] as const)
			page.session.playback.report({ position, duration: 100, playing }, 'v')
		await settle()
		page.session.openPost('b')
		await settle()
	})
	await page.session.reader.retryPosts()
	await settle()
	assert.equal(page.openPost()?.postId, 'b')
	assert.equal(page.openPost()?.playback, undefined)
	assert.deepEqual(get(page.session.openChange).change, {})
})

test('a Post opened again starts from its own state', async () => {
	const page = await openSearch('/search?q=a')
	page.session.openPost('a')
	await settle()
	posts = posts.map((p) => ({ ...p, read: true }))
	await page.push('userPosts.readChanged', readAll(news))
	page.session.closePost()
	await settle()
	await page.session.reader.toggleRead('a')
	assert.equal(page.row('a').read, false)
	page.session.openPost('a')
	await settle()
	page.session.closePost()
	await settle()
	assert.equal(page.row('a').read, true)
})

test('another account never sees the earlier marks on the open Post', async () => {
	const page = await openSearch('/search?q=a&post=a')
	unmatched.add('a')
	page.session.results.retry()
	await settle()
	const favorite = {
		postId: 'a',
		rssLink: news,
		read: true,
		favoriteAt: '2026-12-24T10:00:00.000Z',
		laterAt: null,
	} as RealtimeEvents['userPost.changed']
	await page.push('userPost.changed', favorite)
	// Settles the first change; the second is still only live.
	await page.session.reader.toggleRead('b')
	await page.push('userPost.changed', favorite)
	posts = [post('a'), post('b')]
	await page.accountChanged('reader-2')
	assert.equal(page.openPost()?.favoriteAt, undefined)
	assert.equal(page.openPost()?.read, false)
})

test('a Source and a Kind chosen quickly never leave a pair that finds nothing', async () => {
	const page = await openSearch(
		`/search?q=a&source=${encodeURIComponent(news)}`,
	)
	let loaded = page.hold()
	page.session.setSource(video)
	page.session.setKind('posts')
	await loaded()
	assert.deepEqual(searches.at(-1), { q: 'a', kind: 'posts', limit: 50 })

	loaded = page.hold()
	page.session.setKind('video')
	page.session.setSource(news)
	await loaded()
	assert.deepEqual(searches.at(-1), { q: 'a', source: news, limit: 50 })
})

test('an order chosen while Back loads applies to the earlier words', async () => {
	const page = await openSearch('/search?q=old')
	page.session.openPost('a')
	await settle()
	page.session.type('new')
	await page.pause()
	const loaded = page.hold()
	void page.back()
	page.session.setSort('newest')
	await loaded()
	assert.equal(page.history.at(-1), '/search?q=old&sort=newest')
	assert.equal(get(page.session.typed), 'old')
})

test('an order chosen before Back stays with the search it was chosen for', async () => {
	const page = await openSearch('/search?q=old')
	await page.follow('/search?q=new')
	page.hold()
	void page.follow('/search?q=new&post=a')
	page.session.setSort('newest')
	await page.back()
	assert.equal(page.history.at(-1), '/search?q=old')
})

test('an order chosen before Back is kept when the words stay the same', async () => {
	const page = await openSearch('/search?q=bat')
	await page.follow('/search?q=bat&post=a')
	page.hold()
	void page.follow('/search?q=bat&post=b')
	page.session.setSort('newest')
	await page.back()
	assert.equal(page.history.at(-1), '/search?q=bat&sort=newest')
})

test('a reload that ends after another account signed in keeps nothing of the earlier one', async () => {
	posts = [post('v', { kind: 'video' })]
	const page = await openSearch('/search?q=a&post=v')
	unmatched.add('v')
	page.session.results.retry()
	await settle()
	page.duringReload(async () => {
		for (const [position, playing] of [
			[10, true],
			[95, false],
		] as const)
			page.session.playback.report({ position, duration: 100, playing }, 'v')
		await settle()
		assert.equal(page.openPost()?.read, true)
		posts = [post('v', { kind: 'video' })]
		await page.accountChanged('reader-2')
	})
	await page.session.reader.retryPosts()
	await settle()
	assert.equal(page.openPost()?.playback, undefined)
	assert.equal(page.openPost()?.read, false)
})

const readAll = (rssLink: string) => ({
	userId: 'reader-1',
	read: true,
	rssLinks: [rssLink],
	count: 1,
})

test('Mark all as read elsewhere updates the loaded results in place', async () => {
	posts = ['a', 'b', 'c', 'd', 'e'].map((id) => post(id))
	pageSize = 2
	const page = await openSearch('/search?q=a')
	await page.session.results.loadMore()
	assert.deepEqual(page.ids(), ['a', 'b', 'c', 'd'])

	// Not a Source with a result here: nothing to ask.
	const asked = searches.length
	const states = () =>
		requests.filter((route) => route === 'POST /feed/posts/unread-among').length
	await page.push('userPosts.readChanged', readAll(video))
	assert.equal(states(), 0)

	posts = posts.map((p) => ({ ...p, read: true }))
	await page.push('userPosts.readChanged', readAll(news))
	assert.deepEqual(page.ids(), ['a', 'b', 'c', 'd'])
	assert.ok(['a', 'b', 'c', 'd'].every((id) => page.row(id).read))
	assert.equal(states(), 1)
	assert.equal(searches.length, asked, 'no search is repeated')
	await page.session.results.loadMore()
	assert.deepEqual(page.ids(), ['a', 'b', 'c', 'd', 'e'])

	fails.add('POST /feed/posts/unread-among')
	await page.push('userPosts.readChanged', readAll(news))
	assert.equal(page.ids().length, 5)
	assert.equal(get(page.session.results).error, null)
})

test('a closed page neither searches nor reads later', async () => {
	const page = await openSearch('/search?q=a')
	page.session.type('later')
	page.session.dispose()
	await page.pause()
	assert.equal(searches.length, 1)
})

test("a position saved late never shows on the next account's Post", async () => {
	posts = [post('v', { kind: 'video', rssLink: video })]
	const page = await openSearch('/search?q=v&post=v')
	const { playback } = page.session
	const release = holdAnswer('POST /feed/items/playback')
	playback.report({ position: 0, duration: 100, playing: true }, 'v')
	playback.report({ position: 95, duration: 100, playing: false }, 'v')
	posts = [post('v', { kind: 'video', rssLink: video })]
	await page.accountChanged('reader-2')
	await release()
	assert.equal(page.row('v').playback, undefined)
	assert.equal(page.openPost()!.read, false)
})

test('an article read late on leaving stays unread for the next account', async () => {
	const page = await openSearch('/search?q=a&post=a')
	const release = holdAnswer('POST /feed/items/read')
	page.session.closePost()
	await settle()
	posts = [post('a')]
	await page.accountChanged('reader-2')
	await release()
	assert.equal(page.row('a').read, false)
})

test('a read state set late by hand does not reach the next account', async () => {
	const page = await openSearch('/search?q=a')
	const release = holdAnswer('POST /feed/items/read')
	const marking = page.session.reader.toggleRead('a')
	await settle()
	posts = [post('a')]
	await page.accountChanged('reader-2')
	await release()
	await marking
	assert.equal(page.row('a').read, false)
})

test('a change that arrives while a Post opens shows on it, also outside the results', async () => {
	const page = await openSearch('/search?q=a')
	unmatched.add('a')
	page.session.results.retry()
	await settle()
	const loaded = page.hold()
	void page.follow('/search?q=a&post=a')
	await page.push('userPost.changed', {
		postId: 'a',
		rssLink: news,
		read: false,
		favoriteAt: '2026-12-24T10:00:00.000Z',
		laterAt: null,
	} as RealtimeEvents['userPost.changed'])
	await loaded()
	assert.equal(page.openPost()?.favoriteAt, '2026-12-24T10:00:00.000Z')
})

test('a change made while a search loads is kept by its answer', async () => {
	const page = await openSearch('/search?q=a')
	const release = holdAnswer('POST /search/posts')
	page.session.results.retry()
	await settle()
	await page.session.reader.toggleRead('a')
	assert.equal(page.row('a').read, true)
	await release()
	assert.equal(page.row('a').read, true)
})

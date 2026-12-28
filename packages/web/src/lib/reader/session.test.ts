import '../../../../../tests/stand-in/node-imports.ts'
import assert from 'node:assert/strict'
import { afterEach, beforeEach, mock, test } from 'node:test'
import { get } from 'svelte/store'
import type { OpenedPost, PostSummary, TopicNode, TopicTree } from '../api.ts'
import { StandInServer } from '../../../../../tests/stand-in/server.ts'
import { muting } from '../muting/state.ts'
import { createRealtime } from '../realtime/state.ts'
import type { RealtimeEventName, RealtimeEvents } from '../realtime/events.ts'
import { EMPTY_TREE } from '../topics/tree.ts'
import { kindFromParam, resolveRouteKey, topicView } from './href.ts'
import { emptyLive } from './live.ts'
import { NEW_POSTS } from './post-list.ts'
import {
	createReaderSession,
	latestOpenedPost,
	type ReaderPage,
} from './session.ts'
import { unreadTotal } from './unread.ts'

// The contracts load only once `node-imports.ts` has run.
const { answerProblems } =
	await import('../../../../../tests/stand-in/contracts.ts')

/*
 * The real state modules, connected as the page connects them. Only the outer
 * seams are fake: the API (`fetch`, answered by the stand-in the browser specs
 * use too), the event stream, navigation, browser storage and timers. A test
 * acts as the reader or the server and reads what the page would show, so it
 * fails when two modules are connected wrongly.
 */

const user = 'reader-1'
const news = 'https://news.example/feed'
const blog = 'https://blog.example/feed'
const video = 'https://www.youtube.com/channel/one'

function post(
	postId: string,
	rssLink: string,
	patch: Partial<PostSummary> = {},
): PostSummary {
	return {
		postId,
		rssLink,
		link: `https://posts.example/${postId}`,
		pubDate: '2026-12-01T00:00:00.000Z',
		contentSnippet: '',
		read: false,
		canSubscribe: false,
		subscribed: true,
		kind: rssLink === video ? 'video' : 'posts',
		...patch,
	}
}

const topic = (id: string): TopicNode => ({
	id,
	parentId: null,
	name: id,
	position: 0,
})

const at = '2026-11-01T00:00:00.000Z'

/** The stand-in API behind `fetch`, with the state a test sets and reads. */
function fakeApi() {
	const api = new StandInServer({ id: user, email: 'reader@example.com' })
	api.sources = [news, blog, video].map((rssLink) => ({
		rssLink,
		kind: rssLink === video ? 'video' : 'posts',
		fetched: true,
		lastFetchAt: new Date().toISOString(),
		refresh: {},
	}))
	const server = {
		/** Every request, as "METHOD /path". */
		requests: [] as string[],
		/** Answers the real API could not have given. */
		problems: [] as string[],
		get posts(): PostSummary[] {
			return api.posts.map((row) => api.summary(row))
		},
		set posts(posts: PostSummary[]) {
			api.posts = posts.map((given) => ({
				postId: given.postId,
				rssLink: given.rssLink,
				title: given.postId,
				link: given.link,
				publishedAt: given.pubDate,
				contentSnippet: given.contentSnippet,
				content: '',
				waiting: false,
				read: given.read,
				favoriteAt: given.favoriteAt,
				laterAt: given.laterAt,
				playback: given.playback,
			}))
		},
		set followed(rssLinks: string[]) {
			api.subscriptions = []
			for (const rssLink of rssLinks) api.follow({ rssLink, subscribedAt: at })
		},
		get tree(): TopicTree {
			const { json } = api.answer({ method: 'GET', path: '/topics' })
			return (json as { tree: TopicTree }).tree
		},
		/** Places the named Subscriptions; the others stay in the root level. */
		set tree({ topics, subscriptions }: Omit<TopicTree, 'revision'>) {
			api.topics = topics
			for (const { rssLink, topicId, position } of subscriptions)
				Object.assign(
					api.subscriptions.find((row) => row.rssLink === rssLink)!,
					{ topicId, position },
				)
		},
		feeds: () => api.feeds(),
		unread: () => api.unreadTotal(),
		change(postId: string, patch: { read: boolean }) {
			Object.assign(
				api.posts.find((row) => row.postId === postId)!,
				patch,
			)
		},
		count: (request: string) =>
			server.requests.filter((entry) => entry === request).length,
	}
	server.followed = [news, blog, video]

	const fetch = async (input: string | URL | Request, init?: RequestInit) => {
		const url = new URL(String(input), 'https://reader.example')
		const method = init?.method ?? 'GET'
		const path = url.pathname.replace(/^\/api/, '')
		server.requests.push(`${method} ${path}`)
		const { status, json } = api.answer({
			method,
			path,
			query: url.searchParams,
			body: init?.body ? JSON.parse(String(init.body)) : {},
		})
		const text = JSON.stringify(json)
		for (const problem of answerProblems(method, path, { status, text }))
			server.problems.push(`${method} ${path} → ${status}: ${problem}`)
		return new Response(text, { status })
	}
	return { server, fetch }
}

/** Lets every answer on its way arrive (the stand-in answers at once). */
async function settle() {
	for (let turn = 0; turn < 20; turn++)
		await new Promise((done) => setImmediate(done))
}

let server: ReturnType<typeof fakeApi>['server']

beforeEach(() => {
	mock.restoreAll()
	mock.timers.reset()
	mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
	const api = fakeApi()
	server = api.server
	mock.method(globalThis, 'fetch', api.fetch)
	const saved = new Map<string, string>()
	Object.defineProperty(globalThis, 'localStorage', {
		configurable: true,
		value: {
			getItem: (key: string) => saved.get(key) ?? null,
			setItem: (key: string, value: string) => void saved.set(key, value),
		},
	})
	unreadTotal.stop()
})

afterEach(() => assert.deepEqual(server.problems, []))

/** Opens the reader page at an address, as SvelteKit would. */
async function openReader(href = '/') {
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
	const visited: string[] = []
	let url = new URL(href, 'https://reader.example')
	let data: ReaderPage

	function load() {
		const feeds = server.feeds()
		const source = resolveRouteKey(
			url.searchParams.get('source') ?? '',
			feeds.map((feed) => feed.rssLink),
		)
		const id = resolveRouteKey(
			url.searchParams.get('post') ?? '',
			server.posts.map((p) => p.postId),
		)
		const opened = server.posts.find((p) => p.postId === id)
		data = {
			account: {
				id: user,
				email: 'reader@example.com',
				searchEnabled: false,
				searchText: true,
			},
			kind: kindFromParam(url.searchParams.get('kind')),
			source: source ?? '',
			post: id ?? '',
			feeds,
			feedsAskedAt: Date.now(),
			topics: server.tree,
			topicsError: null,
			error: null,
			itemsError: null,
			openedPost: opened ? ({ ...opened, content: '' } as OpenedPost) : null,
		}
	}
	load()

	const session = createReaderSession(() => data, {
		navigate: async (to) => {
			visited.push(to)
			await go(to)
		},
		reloadPage: async () => {
			load()
			session.received()
		},
		replaceUrl: (next) => {
			visited.push(`replace ${next.pathname}${next.search}`)
			url = next
		},
		realtime,
	})
	async function go(to: string) {
		url = new URL(to, url)
		load()
		session.received()
		session.arrived(url)
		await settle()
	}

	const stop = session.connect(user)
	session.received()
	session.arrived(url)
	await settle()
	return {
		session,
		visited,
		stop,
		/** The reader follows a link in the page. */
		go,
		open: (source: string, postId?: string) =>
			go(
				`/?${new URLSearchParams({ source, ...(postId ? { post: postId } : {}) })}`,
			),
		/** The server publishes a live event. */
		async push<N extends RealtimeEventName>(name: N, event: RealtimeEvents[N]) {
			listeners.get(name)!({
				data: JSON.stringify(event),
				lastEventId: '',
			} as MessageEvent)
			await settle()
		},
		/** Another tab signed in: the page has that account now. */
		accountChanged(id: string) {
			data = { ...data, account: { ...data.account!, id } }
			session.received()
		},
		/** The Topics fail to load. */
		failTopics() {
			data = { ...data, topics: EMPTY_TREE, topicsError: 'No answer' }
			session.received()
		},
		shown: () => get(session.postList).items.map((item) => item.postId),
	}
}

test('arriving shows the open list and the unread badge', async () => {
	server.posts = [post('n1', news), post('n2', news, { read: true })]

	const reader = await openReader()

	assert.deepEqual(reader.shown(), ['n1'])
	assert.equal(get(unreadTotal), 1)
})

test('leaving an article reads it, takes it off New posts and refreshes the badge', async () => {
	server.posts = [post('n1', news), post('b1', blog)]
	const reader = await openReader()

	await reader.open(NEW_POSTS, 'n1')
	assert.deepEqual(reader.shown(), ['n1', 'b1'])
	await reader.open(NEW_POSTS)

	assert.deepEqual(reader.shown(), ['b1'])
	assert.equal(get(unreadTotal), 1)
})

test('unsubscribing takes the Source out of New posts', async () => {
	server.posts = [post('n1', news), post('b1', blog)]
	const reader = await openReader()

	await reader.session.reader.unsubscribe(news)
	await settle()

	assert.deepEqual(reader.shown(), ['b1'])
	assert.equal(get(unreadTotal), 1)
})

test('unsubscribing takes the Source out of the open Topic that holds it', async () => {
	server.posts = [post('n1', news), post('b1', blog)]
	server.tree = {
		topics: [topic('tech')],
		subscriptions: [
			{ rssLink: news, topicId: 'tech', position: 0 },
			{ rssLink: blog, topicId: 'tech', position: 1 },
		],
	}
	const reader = await openReader(`/?source=${topicView('tech')}`)
	assert.deepEqual(reader.shown(), ['n1', 'b1'])

	await reader.session.reader.unsubscribe(news)
	await settle()

	assert.deepEqual(reader.shown(), ['b1'])
})

test('unsubscribing from a Source the open list does not show leaves the list alone', async () => {
	server.posts = [post('n1', news)]
	const reader = await openReader(`/?source=${encodeURIComponent(news)}`)

	await reader.session.reader.unsubscribe(blog)
	await settle()

	assert.equal(server.count('GET /feed/posts'), 1)
})

test('unsubscribing from the open Source goes to New posts', async () => {
	server.posts = [post('n1', news), post('b1', blog)]
	const reader = await openReader(`/?source=${encodeURIComponent(news)}`)

	await reader.session.reader.unsubscribe(news)
	await settle()

	assert.deepEqual(reader.visited, ['/'])
	assert.deepEqual(reader.shown(), ['b1'])
})

test('a Subscription moved into the open Topic brings its Posts', async () => {
	server.posts = [post('n1', news), post('b1', blog)]
	server.tree = {
		topics: [topic('tech')],
		subscriptions: [
			{ rssLink: news, topicId: 'tech', position: 0 },
			{ rssLink: blog, topicId: null, position: 0 },
		],
	}
	const reader = await openReader(`/?source=${topicView('tech')}`)
	assert.deepEqual(reader.shown(), ['n1'])

	await reader.session.topics.moveSubscription(blog, { parentId: 'tech' })
	await settle()

	assert.deepEqual(reader.shown(), ['n1', 'b1'])
	assert.deepEqual(reader.visited, [])
})

test('deleting the open Topic goes to New posts and keeps the Kind', async () => {
	server.posts = [post('n1', news)]
	server.tree = {
		topics: [topic('tech')],
		subscriptions: [{ rssLink: news, topicId: 'tech', position: 0 }],
	}
	const reader = await openReader(`/?kind=posts&source=${topicView('tech')}`)

	reader.session.topics.requestDelete('tech')
	await reader.session.topics.confirmDelete()
	await settle()

	assert.deepEqual(reader.visited, ['/?kind=posts'])
})

test('a Topic change while another list is open does not load it again', async () => {
	server.posts = [post('n1', news)]
	server.tree = {
		topics: [topic('tech')],
		subscriptions: [{ rssLink: news, topicId: null, position: 0 }],
	}
	const reader = await openReader()

	await reader.session.topics.moveSubscription(news, { parentId: 'tech' })
	await settle()

	assert.equal(server.count('GET /feed/posts'), 1)
})

test('an open article the reader marks unread stays unread, and in New posts, after leaving it', async () => {
	server.posts = [post('n1', news)]
	const reader = await openReader()
	await reader.open(NEW_POSTS, 'n1')

	await reader.session.reader.toggleRead('n1')
	await reader.session.reader.toggleRead('n1')
	await reader.open(NEW_POSTS)

	assert.equal(server.unread(), 1)
	assert.deepEqual(reader.shown(), ['n1'])
})

test('a Post marked read shows as read in the open list and lowers the badge', async () => {
	server.posts = [post('n1', news)]
	const reader = await openReader()

	await reader.session.reader.toggleRead('n1')
	await settle()

	assert.equal(get(reader.session.postList).items[0]?.read, true)
	assert.equal(get(unreadTotal), 0)
})

test('Edit structure drafts the shown Topics, and not while they failed to load', async () => {
	server.tree = { topics: [topic('tech')], subscriptions: [] }
	const reader = await openReader()

	reader.session.topics.openStructure('tech')
	assert.equal(get(reader.session.topics).structure.open, true)
	assert.equal(get(reader.session.structure).selected, 'tech')
	assert.deepEqual(
		get(reader.session.structure).draft?.topics.map((t) => t.id),
		['tech'],
	)

	reader.session.structure.requestClose()
	assert.equal(get(reader.session.topics).structure.open, false)
	assert.equal(get(reader.session.structure).draft, null)

	reader.failTopics()
	reader.session.topics.openStructure('tech')
	assert.equal(get(reader.session.topics).structure.open, false)
})

const readIn = (rssLink: string) => ({
	userId: user,
	read: true,
	rssLinks: [rssLink],
	count: 1,
})
const minute = { position: 60, duration: 600 }
const nearlyDone = { position: 580, duration: 600 }

test('watching a video to its end reads it and lowers the badge; a saved position alone does not', async () => {
	server.posts = [post('v1', video), post('n1', news)]
	const reader = await openReader()
	await reader.open(NEW_POSTS, 'v1')
	const { playback } = reader.session

	playback.report({ ...minute, playing: true }, 'v1')
	playback.report({ ...minute, playing: false }, 'v1')
	await settle()
	const [started] = get(reader.session.postList).items
	assert.deepEqual([started.read, started.playback], [false, minute])
	assert.equal(server.count('GET /feed/unread-total'), 1)

	playback.report({ ...nearlyDone, playing: true }, 'v1')
	playback.report({ ...nearlyDone, playing: false }, 'v1')
	await settle()
	const [finished] = get(reader.session.postList).items
	assert.deepEqual([finished.read, finished.playback], [true, nearlyDone])
	assert.equal(get(unreadTotal), 1)
})

test('leaving a video saves its position; an article keeps none', async () => {
	server.posts = [post('v1', video), post('n1', news)]
	const reader = await openReader()
	await reader.open(NEW_POSTS, 'v1')
	reader.session.playback.report({ ...minute, playing: true }, 'v1')

	await reader.open(NEW_POSTS, 'n1')
	assert.deepEqual(server.posts[0].playback, minute)

	reader.session.playback.report({ ...minute, playing: true }, 'n1')
	await reader.open(NEW_POSTS)
	assert.equal(server.posts[1].playback, undefined)
})

test('Mark all as read in another tab empties New posts here', async () => {
	server.posts = [post('n1', news), post('b1', blog)]
	const reader = await openReader()
	assert.deepEqual(reader.shown(), ['n1', 'b1'])

	server.change('n1', { read: true })
	await reader.push('userPosts.readChanged', readIn(news))

	assert.deepEqual(reader.shown(), ['b1'])
})

test('Mark all as read of Sources outside the open Topic leaves its list alone', async () => {
	server.posts = [post('n1', news), post('b1', blog)]
	server.tree = {
		topics: [topic('tech')],
		subscriptions: [
			{ rssLink: news, topicId: 'tech', position: 0 },
			{ rssLink: blog, topicId: null, position: 0 },
		],
	}
	const reader = await openReader(`/?source=${topicView('tech')}`)

	await reader.push('userPosts.readChanged', readIn(blog))
	assert.equal(server.count('GET /feed/posts'), 1)

	server.change('n1', { read: true })
	await reader.push('userPosts.readChanged', readIn(news))
	assert.equal(get(reader.session.postList).items[0]?.read, true)
})

test('Unmute brings a muted Post back into the open list', async () => {
	server.posts = [post('one', news), post('two', news)]
	const { shown, open } = await openReader()
	await open(news)
	const release = muting.connect(user)
	muting.startRule({ rssLink: news })
	muting.change({ phrase: 'one' })
	await muting.save()
	await settle()
	assert.deepEqual(shown(), ['two'])
	assert.equal(get(unreadTotal), 1)
	await muting.unmutePost('one')
	await settle()
	assert.deepEqual(shown().toSorted(), ['one', 'two'])
	release()
})

test('Show muted reveals muted Posts; marking one unread drops the mark', async () => {
	server.posts = [post('one', news), post('two', news)]
	const { session, shown, open } = await openReader()
	await open(news)
	const release = muting.connect(user)
	muting.startRule()
	muting.change({ phrase: 'one' })
	await muting.save()
	await settle()
	session.changeFilters({ showMuted: true })
	await settle()
	const row = () =>
		get(session.postList).items.find(({ postId }) => postId === 'one')
	assert.equal(shown().length, 2)
	assert.equal(row()?.muted?.reason, 'rule')
	await session.reader.toggleRead('one')
	assert.deepEqual([row()?.read, row()?.muted], [false, undefined])
	release()
})

test('older Posts of a shown Source continue the open list', async () => {
	server.posts = [post('n1', news)]
	const reader = await openReader(`/?source=${encodeURIComponent(news)}`)

	server.posts = [
		...server.posts,
		post('old1', news, { read: true, pubDate: '2026-10-01T00:00:00.000Z' }),
	]
	await reader.push('source.olderPosts', {
		rssLink: blog,
		state: 'loading',
		loaded: 1,
	})
	assert.deepEqual(reader.shown(), ['n1'])
	await reader.push('source.olderPosts', {
		rssLink: news,
		state: 'loading',
		loaded: 1,
	})

	assert.deepEqual(reader.shown(), ['n1', 'old1'])
})

test('a refresh offers what it found without the event stream; showing it empties the bar', async () => {
	server.posts = [post('n1', news)]
	const reader = await openReader(`/?source=${encodeURIComponent(news)}`)

	server.posts = [post('n2', news), ...server.posts]
	await reader.session.reader.refresh()
	await settle()
	assert.deepEqual(reader.shown(), ['n1'])
	assert.deepEqual(get(reader.session.live).discovered, { [news]: ['n2'] })

	await reader.session.showNewPosts()
	assert.deepEqual(reader.shown(), ['n2', 'n1'])
	assert.deepEqual(get(reader.session.live).discovered, {})
})

test('a video another tab read while it was open leaves New posts when the reader leaves it', async () => {
	server.posts = [post('v1', video), post('n1', news)]
	const reader = await openReader()
	await reader.open(NEW_POSTS, 'v1')

	server.change('v1', { read: true })
	await reader.push('userPost.changed', {
		userId: user,
		postId: 'v1',
		rssLink: video,
		read: true,
		favoriteAt: null,
		laterAt: null,
	})
	await reader.open(NEW_POSTS)

	assert.deepEqual(reader.shown(), ['n1'])
})

test('opening a Post reads its Notification, every time', async () => {
	server.posts = [post('n1', news)]
	const reader = await openReader()

	await reader.open(NEW_POSTS, 'n1')
	await reader.open(NEW_POSTS)
	await reader.open(NEW_POSTS, 'n1')

	assert.equal(server.count('POST /notifications/read-by-post'), 2)
})

test('the first Subscription starts the guide and the first opened Post ends it', async () => {
	server.followed = []
	server.posts = [post('n1', news)]
	const reader = await openReader()
	const { onboarding } = reader.session
	assert.equal(get(onboarding).step, 'subscribe')

	await reader.session.reader.addSuggested(news)
	await reader.session.reader.subscribeToSource()
	await settle()
	assert.deepEqual(get(onboarding), { step: 'open-post', sources: [news] })

	await reader.open(news, 'n1')
	assert.equal(get(onboarding).step, 'done')
})

test('unsubscribing from the only guided Source starts the guide again', async () => {
	server.followed = []
	const reader = await openReader()
	await reader.session.reader.addSuggested(news)
	await reader.session.reader.subscribeToSource()

	mock.timers.tick(1)
	await reader.session.reader.unsubscribe(news)
	await settle()

	assert.equal(get(reader.session.onboarding).step, 'subscribe')
})

test('a Kind tab is remembered and opens again with an address that names none', async () => {
	server.posts = [post('v1', video), post('n1', news)]
	const reader = await openReader()

	reader.session.selectKind('video')
	await settle()
	assert.deepEqual(reader.visited, ['/?kind=video'])
	assert.deepEqual(reader.shown(), ['v1'])

	await reader.go('/')
	assert.deepEqual(reader.visited, ['/?kind=video', '/?kind=video'])
	assert.deepEqual(reader.shown(), ['v1'])
})

test('a filter change loads the list again, and a link can turn Unread on', async () => {
	server.posts = [
		post('n1', news),
		post('n2', news, { read: true, pubDate: '2026-11-30T00:00:00.000Z' }),
	]
	const reader = await openReader(`/?source=${encodeURIComponent(news)}`)
	assert.deepEqual(reader.shown(), ['n1', 'n2'])

	reader.session.changeFilters({ unread: true })
	await settle()
	assert.deepEqual(reader.shown(), ['n1'])

	await reader.go(`/?source=${encodeURIComponent(blog)}&unread=1`)
	assert.equal(get(reader.session.filters).unread, true)
})

test('arriving with ?add=1 opens Add a subscription and drops the flag', async () => {
	const reader = await openReader('/?kind=posts&add=1')

	assert.equal(get(reader.session.reader).add.open, true)
	assert.deepEqual(reader.visited, ['replace /?kind=posts'])
})

test('a disposed session saves the open video and ignores later answers', async () => {
	server.posts = [post('v1', video)]
	const reader = await openReader()
	await reader.open(NEW_POSTS, 'v1')
	reader.session.playback.report({ ...minute, playing: true }, 'v1')

	reader.session.dispose()
	await settle()

	assert.deepEqual(server.posts[0].playback, minute)
	await reader.session.postList.reload()
	assert.equal(server.count('GET /feed/posts'), 1)
})

test('leaving the signed-in reader closes the structure dialog and stops the badge', async () => {
	server.tree = { topics: [topic('tech')], subscriptions: [] }
	server.posts = [post('n1', news)]
	const reader = await openReader()
	reader.session.topics.openStructure('tech')

	reader.stop()
	reader.session.release()

	assert.equal(get(reader.session.structure).draft, null)
	assert.deepEqual(get(reader.session.topics).tree, EMPTY_TREE)
	assert.equal(get(unreadTotal), 0)
	await reader.push('userPosts.readChanged', readIn(news))
	assert.equal(server.count('GET /feed/posts'), 1)
})

test('the open Post shows the marks of its list row, else those of other tabs', () => {
	const opened: OpenedPost = {
		...post('n1', news, { favoriteAt: '2026-12-01T00:00:00.000Z' }),
		content: 'text',
	}
	const at = { openedPost: opened, post: 'n1' }
	const live = {
		...emptyLive(),
		userPosts: { n1: { read: true, laterAt: '2026-12-03T00:00:00.000Z' } },
	}

	const row = post('n1', news, { playback: minute })
	const fromRow = latestOpenedPost(at, [row], live)
	assert.equal(fromRow?.read, false)
	assert.equal(fromRow?.favoriteAt, undefined)
	assert.deepEqual(fromRow?.playback, minute)
	assert.equal(fromRow?.content, 'text')

	const fromLive = latestOpenedPost(at, [], live)
	assert.equal(fromLive?.read, true)
	assert.equal(fromLive?.favoriteAt, opened.favoriteAt)
	assert.equal(fromLive?.laterAt, '2026-12-03T00:00:00.000Z')

	assert.equal(latestOpenedPost({ ...at, post: 'n2' }, [row], live), null)
})

/** Answers to this request wait until the returned function is called. */
function holdAnswer(request: string) {
	let release = () => {}
	const gate = new Promise<void>((done) => (release = done))
	const answer = globalThis.fetch
	mock.method(
		globalThis,
		'fetch',
		async (...args: Parameters<typeof fetch>) => {
			const response = await answer(...args)
			const { pathname } = new URL(String(args[0]), 'https://reader.example')
			if (
				`${args[1]?.method ?? 'GET'} ${pathname.replace(/^\/api/, '')}` ===
				request
			)
				await gate
			return response
		},
	)
	return async () => {
		release()
		await settle()
	}
}

test("a position saved late never shows on the next account's Post", async () => {
	server.posts = [post('v1', video, { kind: 'video' })]
	const reader = await openReader()
	await reader.open(video, 'v1')
	const release = holdAnswer('POST /feed/items/playback')
	const { playback } = reader.session
	playback.report({ position: 0, duration: 100, playing: true }, 'v1')
	playback.report({ position: 40, duration: 100, playing: false }, 'v1')
	reader.accountChanged('reader-2')
	await release()
	assert.equal(get(reader.session.postList).items[0]!.playback, undefined)
})

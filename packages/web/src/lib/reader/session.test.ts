import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'
import { get } from 'svelte/store'
import type {
	OpenedPost,
	PostSummary,
	TimelineFeed,
	TopicNode,
	TopicTree,
} from '../api.ts'
import { createRealtime } from '../realtime/state.ts'
import type { RealtimeEventName, RealtimeEvents } from '../realtime/events.ts'
import { EMPTY_TREE, subscriptionsUnder } from '../topics/tree.ts'
import { kindFromParam, resolveRouteKey, topicView } from './href.ts'
import { emptyLive } from './live.ts'
import { NEW_POSTS } from './post-list.ts'
import {
	createReaderSession,
	latestOpenedPost,
	type ReaderPage,
} from './session.ts'
import { unreadTotal } from './unread.ts'

/*
 * The real state modules, connected as the page connects them. Only the outer
 * seams are fake: the API (`fetch`), the event stream, navigation, browser
 * storage and timers. A test acts as the reader or the server and reads what
 * the page would show, so it fails when two modules are connected wrongly.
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

/** The API in memory: Posts, Subscriptions and Topics as the server has them. */
function fakeApi() {
	const server = {
		posts: [] as PostSummary[],
		followed: [news, blog, video],
		tree: EMPTY_TREE as TopicTree,
		olderPosts: {} as Record<string, TimelineFeed['olderPosts']>,
		/** Every request, as "METHOD /path". */
		requests: [] as string[],
		feeds(): TimelineFeed[] {
			return server.followed.map((rssLink) => ({
				rssLink,
				kind: rssLink === video ? 'video' : 'posts',
				postCount: server.posts.filter((p) => p.rssLink === rssLink).length,
				unreadCount: server.unread(rssLink),
				notify: false,
				notifyEmail: false,
				...(server.olderPosts[rssLink]
					? { olderPosts: server.olderPosts[rssLink] }
					: {}),
			}))
		},
		unread: (rssLink?: string) =>
			server.posts.filter(
				(p) =>
					!p.read &&
					server.followed.includes(p.rssLink) &&
					(!rssLink || p.rssLink === rssLink),
			).length,
		change(postId: string, patch: Partial<PostSummary>) {
			server.posts = server.posts.map((p) =>
				p.postId === postId ? { ...p, ...patch } : p,
			)
		},
		count: (request: string) =>
			server.requests.filter((entry) => entry === request).length,
	}

	function list(params: URLSearchParams) {
		const kind = params.get('kind')
		const shown = {
			new: (p: PostSummary) => !p.read && server.followed.includes(p.rssLink),
			subscription: (p: PostSummary) => p.rssLink === params.get('rssLink'),
			topic: (p: PostSummary) =>
				subscriptionsUnder(server.tree, params.get('topicId')!).includes(
					p.rssLink,
				),
			favorite: (p: PostSummary) => !!p.favoriteAt,
			later: (p: PostSummary) => !!p.laterAt,
		}[params.get('list')!]!
		const all = server.posts.filter(shown)
		const posts = all.filter(
			(p) => (!kind || p.kind === kind) && (!params.get('unread') || !p.read),
		)
		const after = params.get('cursor')
		const page = after
			? posts.slice(posts.findIndex((p) => p.postId === after) + 1)
			: posts
		return {
			ok: true,
			posts: page,
			nextCursor: null,
			endCursor: posts.at(-1)?.postId ?? null,
			...(after
				? {}
				: {
						foundBefore: '2026-12-02T00:00:00.000Z',
						count: posts.length,
						listCount: all.length,
					}),
		}
	}

	function answer(method: string, url: URL, body: Record<string, never>) {
		const path = url.pathname.replace(/^\/api/, '')
		server.requests.push(`${method} ${path}`)
		const found = server.posts.find((p) => p.postId === body.postId)
		switch (`${method} ${path}`) {
			case 'GET /feed':
				return { feeds: server.feeds() }
			case 'POST /feed':
				server.followed = [...server.followed, body.rawRssLink]
				return { rssLink: body.rawRssLink }
			case 'DELETE /feed': {
				const rssLink = url.searchParams.get('rawRssLink')!
				server.followed = server.followed.filter((link) => link !== rssLink)
				server.tree = {
					...server.tree,
					subscriptions: server.tree.subscriptions.filter(
						(place) => place.rssLink !== rssLink,
					),
				}
				return { rssLink }
			}
			case 'POST /feed/preview':
				return { rssLink: body.rawRssLink, kind: 'posts', posts: [] }
			case 'POST /feed/refresh':
				return { ok: true }
			case 'GET /feed/posts':
				return list(url.searchParams)
			case 'GET /feed/unread-total':
				return { unreadTotal: server.unread() }
			case 'POST /feed/items/read': {
				const read = 'read' in body ? body.read : !found!.read
				server.change(body.postId, { read })
				return { postId: body.postId, read }
			}
			case 'POST /feed/items/playback': {
				const playback = { position: body.position, duration: body.duration }
				const finished =
					!found!.read && playback.position / playback.duration >= 0.9
				server.change(body.postId, {
					playback,
					...(finished ? { read: true } : {}),
				})
				return { postId: body.postId, finished, playback }
			}
			case 'POST /topics/subscriptions/move': {
				const { rssLink, parentId } = body
				server.tree = {
					...server.tree,
					subscriptions: [
						...server.tree.subscriptions.filter((p) => p.rssLink !== rssLink),
						{ rssLink, topicId: parentId, position: 0 },
					],
				}
				return { tree: server.tree }
			}
			case 'POST /notifications/read-by-post':
				return { marked: 0, unreadCount: 0 }
		}
		if (method === 'DELETE' && path.startsWith('/topics/')) {
			const id = path.slice('/topics/'.length)
			server.tree = {
				...server.tree,
				topics: server.tree.topics.filter((t) => t.id !== id),
				subscriptions: server.tree.subscriptions.map((p) =>
					p.topicId === id ? { ...p, topicId: null } : p,
				),
			}
			return { tree: server.tree }
		}
		throw new Error(`The fake API has no ${method} ${path}`)
	}

	const fetch = async (input: string | URL | Request, init?: RequestInit) => {
		const url = new URL(String(input), 'https://reader.example')
		const body = init?.body ? JSON.parse(String(init.body)) : {}
		return Response.json(answer(init?.method ?? 'GET', url, body))
	}
	return { server, fetch }
}

/** Lets every answer on its way arrive (the fake API answers at once). */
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
			account: { id: user, email: 'reader@example.com' },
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
		revision: '1',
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
		revision: '1',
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
		revision: '1',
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
		revision: '1',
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
	server.tree = { revision: '1', topics: [topic('tech')], subscriptions: [] }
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
		revision: '1',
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

test('older Posts of a shown Source continue the open list', async () => {
	server.posts = [post('n1', news)]
	const reader = await openReader(`/?source=${encodeURIComponent(news)}`)

	server.posts.push(post('old1', news, { read: true }))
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

/*
 * Existing bug, kept as it was on the page: `arrived` empties the live read
 * state before the Post left is looked up in it, so this never sees `true`.
 */
test(
	'a video another tab read while it was open leaves New posts when the reader leaves it',
	{ todo: 'live read state is dropped before the Post is left' },
	async () => {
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
	},
)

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
	server.posts = [post('n1', news), post('n2', news, { read: true })]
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
	server.tree = { revision: '1', topics: [topic('tech')], subscriptions: [] }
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

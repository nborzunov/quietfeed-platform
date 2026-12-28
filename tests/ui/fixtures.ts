import type { Page } from '@playwright/test'
import type {
	NotificationItem,
	OpenedPost,
	PartialHistory,
	PostSummary,
	SearchRequest,
	TimelineFeed,
} from '../../packages/web/src/lib/api.ts'
import type { CustomShortcuts } from '../../packages/api/src/domain/shortcuts/shortcutCatalog.ts'
import type { TopicNode } from '../../packages/api/src/domain/topics/topicTree.ts'
import type { Playback } from '../../packages/api/src/domain/userPosts/playback.ts'
import type { WorldPost } from '../../packages/api/src/test/webBehaviour/world.ts'
import { serverOf, type StandInAnswer } from '../stand-in/server.ts'
import { rawServerText } from './off-contract.ts'
import { searchAnswer } from './search-answer.ts'

export const fixtureOrigin = `http://127.0.0.1:${process.env.UI_TEST_PORT || '5187'}`

/** Browser API calls go under `/api` (see `API_PREFIX` in the web client). */
export function isFixtureApiUrl(url: URL, origin = fixtureOrigin) {
	return (
		url.origin === origin &&
		/^\/api\/(?:auth\/|feed(?:\/|$)|account(?:\/|$)|settings(?:\/|$)|notifications(?:\/|$)|topics(?:\/|$)|search(?:\/|$)|events$)/.test(
			url.pathname,
		)
	)
}

/** The API route path of an intercepted `/api/...` request URL. */
export function apiRoutePath(url: URL): string {
	return url.pathname.replace(/^\/api(?=\/|$)/, '')
}

export const source = 'https://increment.com/feed'
/** A Source without Posts yet; only a reader who starts empty can add it. */
export const quietSource = 'https://quiet.example/feed'
export const now = new Date('2026-11-19T09:00:00Z')

const DAY = 86_400_000
const youtube = 'https://youtube.com/channel/practical'
const spotify = 'https://spotify.com/show/material'

/**
 * A signed-in reader's library, served to the page by the stand-in API
 * (`tests/stand-in/server.ts`). Options set up the state or, where a test needs
 * a failure or an odd page, change an answer; the rules are the stand-in's.
 */
export async function readerFixture(
	page: Page,
	options: {
		failItems?: boolean
		signedOut?: boolean
		emptyFeeds?: boolean
		emptyPosts?: boolean
		urlPostIds?: boolean
		/** Starts with the global Email channel off. */
		emailOff?: boolean
		/** Starts with these Source links on Notify (with Email). */
		notifying?: string[]
		noContent?: boolean
		/** Fixed Subscriptions badge count instead of counting unread fixture Posts. */
		unreadTotal?: number
		/** Replaces every Post's article HTML, e.g. to exercise sanitization. */
		articleContent?: string
		/** The Notification feed, newest first; changed in place as items are read. Default: empty. */
		notifications?: NotificationItem[]
		/** The account's own keyboard shortcuts at the start. Default: none. */
		shortcuts?: CustomShortcuts
		origin?: string
		/** Makes the newest Increment Post (`craft`) a short social Post with these texts. */
		shortPost?: Pick<OpenedPost, 'title' | 'contentSnippet' | 'content'>
		/** Adds this many unread Posts to Increment, for paging. */
		extraPosts?: number
		/** Posts per list page (the API sends 50). */
		pageSize?: number
		/**
		 * Media Posts link to real players (bridges: YouTube, material: Spotify),
		 * with these saved positions by Post id.
		 */
		media?: Record<string, Playback>
		/** Other links for those media Posts, by Post id: another provider's. */
		mediaLinks?: Record<string, string>
		/** Other ids for Posts, by Post id: Bandcamp's name the release to play. */
		postIds?: Record<string, string>
		/** Topics at the start, and the Topic each Source link sits in. Default: none. */
		topics?: { topics: TopicNode[]; places?: Record<string, string> }
		/** Source links still loading their older Posts (`olderPosts: 'loading'`). */
		loadingOlderPosts?: string[]
		/** Source links whose older Posts failed or loaded the whole history. */
		olderPostsStates?: Record<string, 'failed' | 'complete' | 'unreachable'>
		/** Source links whose platform keeps only part of their history. */
		partialHistories?: Record<string, PartialHistory>
		/**
		 * A new reader: no Subscriptions until they add one of the fixture Sources
		 * (or `quietSource`). Its existing Posts then start read, in no collection.
		 */
		startEmpty?: boolean
		/** Has opened a Post before, so an empty library isn't a first run. */
		returning?: boolean
		/** Global search is on. Default: off. */
		search?: boolean
		/** Global search looks inside Posts, not only at titles. Default: on. */
		searchText?: boolean
	} = {},
) {
	/** Shortcut API calls, as `METHOD /path body`. */
	const shortcutRequests: string[] = []
	/** Notification API calls, as `METHOD /path?query` (without `/api`). */
	const notificationRequests: string[] = []
	/** Saved positions, as `postId position/duration`. */
	const playbackRequests: string[] = []
	await page.clock.setFixedTime(now)
	if (options.returning)
		await page.addInitScript(() =>
			localStorage.setItem(
				'onboarding:visual-review',
				JSON.stringify({ step: 'done', sources: [] }),
			),
		)

	const posts: Omit<WorldPost, 'link' | 'contentSnippet' | 'content'>[] = [
		{
			postId: options.urlPostIds
				? 'https://example.com/the-quiet-craft/'
				: 'craft',
			rssLink: source,
			title: 'The quiet craft of maintaining software',
			publishedAt: '2026-11-19T08:00:00Z',
			unread: true,
			favoriteAt: '2026-11-19T08:30:00Z',
			laterAt: '2026-11-18T08:30:00Z',
		},
		{
			postId: 'tools',
			rssLink: source,
			title: 'Building tools that last',
			publishedAt: '2026-11-18T08:00:00Z',
			favoriteAt: '2026-11-18T08:30:00Z',
		},
		{
			postId: 'room',
			rssLink: source,
			title: 'Making room for the long view',
			publishedAt: '2026-11-17T08:00:00Z',
			unread: true,
		},
		{
			postId: 'progress',
			rssLink: 'https://worksinprogress.co/feed',
			title: 'The patient work of building a city',
			publishedAt: '2026-11-18T10:00:00Z',
			unread: true,
			laterAt: '2026-11-19T08:30:00Z',
		},
		{
			postId: 'bridges',
			rssLink: youtube,
			title: 'What keeps a bridge standing?',
			publishedAt: '2026-11-18T09:00:00Z',
			unread: true,
			favoriteAt: '2026-11-19T08:45:00Z',
			laterAt: '2026-11-17T08:30:00Z',
		},
		{
			postId: 'material',
			rssLink: spotify,
			title: 'A conversation about making',
			publishedAt: '2026-11-16T09:00:00Z',
			laterAt: '2026-11-16T08:30:00Z',
		},
		...Array.from({ length: options.extraPosts ?? 0 }, (_, index) => ({
			postId: `older-${String(index).padStart(3, '0')}`,
			rssLink: source,
			title: `Older field note ${index + 1}`,
			publishedAt: new Date(+now - (3 + index) * DAY).toISOString(),
			unread: true as const,
		})),
	]
	const media: Record<string, string> = options.media
		? {
				bridges: 'https://www.youtube.com/watch?v=bridgesAbcd',
				material: 'https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk',
			}
		: {}
	const snippet =
		'Good tools make space for the work itself. A considered look at the systems we build and the people who maintain them.'
	const article =
		options.articleContent ??
		'<p>Good tools make space for the work itself. The best interfaces help us stay with an idea.</p><h2>A little less friction</h2><p>Small details add up: a clear hierarchy, a considered rhythm, and controls that appear where they are needed.</p>'
	const sources = [
		{ rssLink: source, title: 'Increment', kind: 'posts' as const },
		{
			rssLink: 'https://worksinprogress.co/feed',
			title: 'Works in Progress',
			kind: 'posts' as const,
		},
		{
			rssLink: youtube,
			title: 'Practical Engineering',
			kind: 'video' as const,
		},
		{ rssLink: spotify, title: 'Material Matters', kind: 'podcast' as const },
	]
	const server = serverOf(
		{
			sources: [
				...sources,
				...(options.startEmpty
					? [
							{
								rssLink: quietSource,
								title: 'Quiet Notes',
								kind: 'posts' as const,
							},
						]
					: []),
			].map((entry) => ({
				...entry,
				lastFetchAt: new Date(+now - 7 * 60_000).toISOString(),
				manualAt: +now - 60_000,
				olderPosts: options.loadingOlderPosts?.includes(entry.rssLink)
					? 'loading'
					: options.olderPostsStates?.[entry.rssLink],
			})),
			posts: posts.map((post) => ({
				...post,
				...(options.startEmpty
					? { unread: undefined, favoriteAt: undefined, laterAt: undefined }
					: {}),
				postId: options.postIds?.[post.postId] ?? post.postId,
				playback: options.media?.[post.postId],
				link:
					options.mediaLinks?.[post.postId] ??
					media[post.postId] ??
					'https://example.com/article',
				contentSnippet: snippet,
				content: article,
				...(post.postId === 'craft' ? options.shortPost : {}),
			})),
			subscriptions: options.startEmpty
				? []
				: sources.map(({ rssLink }) => ({
						rssLink,
						...(options.notifying?.includes(rssLink)
							? { notify: true, email: true }
							: {}),
						topicId: options.topics?.places?.[rssLink],
					})),
			topics: options.topics?.topics,
			emailOff: options.emailOff,
		},
		{ id: 'visual-review', email: 'reader@local.test' },
		() => +now,
	)
	server.settings.timezone = 'Europe/Berlin'
	server.shortcuts.custom = { ...options.shortcuts }
	server.notifications = options.notifications ?? []
	server.searchEnabled = options.search ?? false
	server.settings.search.text = options.searchText ?? true
	server.pageSize = options.pageSize ?? server.pageSize

	const stored = { posts: server.posts, subscriptions: server.subscriptions }
	const none = { posts: [], subscriptions: [] }
	let signedOut = false
	/** Specs change these options while the page is open. */
	function applyOptions() {
		if (signedOut !== !!options.signedOut) {
			signedOut = !!options.signedOut
			server.signedIn = !signedOut
		}
		server.posts = (options.emptyPosts ? none : stored).posts
		server.subscriptions = (options.emptyFeeds ? none : stored).subscriptions
	}
	const short = (post: unknown) =>
		(post as PostSummary).postId === 'craft'
			? { ...(post as PostSummary), short: true }
			: post
	/** Changes to an answer that no library state gives. */
	function adjusted(path: string, answer: StandInAnswer): StandInAnswer {
		const json = answer.json as Record<string, unknown>
		if (answer.status !== 200) return answer
		if (path === '/feed/unread-total' && options.unreadTotal !== undefined)
			return { ...answer, json: { ...json, unreadTotal: options.unreadTotal } }
		if (path === '/feed' && options.partialHistories)
			return {
				...answer,
				json: {
					...json,
					feeds: (json.feeds as TimelineFeed[]).map((feed) => ({
						...feed,
						partialHistory: options.partialHistories?.[feed.rssLink],
					})),
				},
			}
		if (path === '/feed/post' && options.shortPost)
			return { ...answer, json: { ...json, post: short(json.post) } }
		if (path === '/feed/posts' && options.shortPost)
			return {
				...answer,
				json: { ...json, posts: (json.posts as PostSummary[]).map(short) },
			}
		if (!options.noContent) return answer
		const blank = { contentSnippet: '' }
		if (path === '/feed/post')
			return {
				...answer,
				json: {
					...json,
					post: { ...(json.post as object), ...blank, content: '' },
				},
			}
		if (path === '/feed/posts')
			return {
				...answer,
				json: {
					...json,
					posts: (json.posts as object[]).map((post) => ({
						...post,
						...blank,
					})),
				},
			}
		return answer
	}
	/** Topic API calls, as `METHOD /path`. */
	const topicRequests: string[] = []
	/** Reaching the end of a list, as `subscription <rssLink>` or `topic <id>`. */
	const listEndRequests: string[] = []
	/** Global searches the page asked for. */
	const searches: SearchRequest[] = []
	await page.route(
		(url) => isFixtureApiUrl(url, options.origin),
		(route) => {
			const request = route.request()
			const url = new URL(request.url())
			const method = request.method()
			const path = apiRoutePath(url)
			// No live stream unless a spec connects one (`live-events.ts`): the
			// client falls back to polling.
			if (path === '/events') return route.abort()
			const body = request.postDataJSON?.() ?? {}
			record(method, path, url.search, body)
			if (path.startsWith('/feed/posts') && options.failItems)
				return route.fulfill(
					rawServerText({
						status: 503,
						json: { error: 'unavailable', message: 'Raw server text' },
					}),
				)
			applyOptions()
			if (path === '/search/posts') {
				searches.push(body as SearchRequest)
				return route.fulfill({
					json: searchAnswer(
						server.posts
							.filter(
								(post) =>
									post.favoriteAt ||
									post.laterAt ||
									server.subscriptions.some(
										(row) => row.rssLink === post.rssLink && !row.removedAt,
									),
							)
							.map((post) => server.opened(post.postId)!),
						body as SearchRequest,
						server.settings.search.text,
						options.pageSize ?? 50,
					),
				})
			}
			const query = url.searchParams
			return route.fulfill(
				adjusted(path, server.answer({ method, path, query, body })),
			)
		},
	)
	function record(
		method: string,
		path: string,
		search: string,
		body: Record<string, unknown>,
	) {
		if (path.startsWith('/notifications'))
			notificationRequests.push(`${method} ${path}${search}`)
		if (path === '/feed/items/playback')
			playbackRequests.push(`${body.postId} ${body.position}/${body.duration}`)
		if (path === '/feed/posts/end')
			listEndRequests.push(
				body.list === 'topic'
					? `topic ${body.topicId}`
					: `subscription ${body.rssLink}`,
			)
		if (method === 'GET') return
		if (path.startsWith('/topics')) topicRequests.push(`${method} ${path}`)
		if (path.startsWith('/settings/shortcuts'))
			shortcutRequests.push(
				`${method} ${path}${body.binding ? ` ${body.binding}` : ''}`,
			)
	}
	return {
		/** The API behind the page, for state and live events. */
		server,
		notificationRequests,
		shortcutRequests,
		/** The saved shortcuts, as the API has them. */
		shortcuts: server.shortcuts,
		playbackRequests,
		topicRequests,
		topics: () => server.tree(),
		listEndRequests,
		searches,
		/** A page of older Posts arrives: read, published before every other Post. */
		storeOlderPosts(rssLink: string, count: number) {
			const { title } = server.source(rssLink)
			const known = stored.posts.filter(
				(post) => post.rssLink === rssLink,
			).length
			for (let index = known; index < known + count; index++)
				stored.posts.push({
					postId: `${title}-older-${index}`,
					rssLink,
					title: `${title} from the archive ${index}`,
					link: 'https://example.com/article',
					publishedAt: new Date(
						Date.parse('2025-01-01T00:00:00Z') - index * DAY,
					).toISOString(),
					contentSnippet: snippet,
					content: article,
					waiting: false,
					read: true,
				})
		},
		/** The Source publishes a Post and a crawl finds it: it arrives unread. */
		publish(rssLink: string, title: string) {
			const postId = `published-${stored.posts.length}`
			stored.posts.push({
				postId,
				rssLink,
				title,
				link: 'https://example.com/article',
				publishedAt: new Date(+now + 60_000).toISOString(),
				contentSnippet: snippet,
				content: article,
				waiting: true,
				read: true,
			})
			applyOptions()
			server.crawl(rssLink)
			return postId
		},
		/** The Source's older Posts finished loading. */
		finishOlderPosts(rssLink: string) {
			server.source(rssLink).olderPosts = 'complete'
		},
		/** The Source's older-Posts load is now in this state (a retry moved it on). */
		setOlderPosts(
			rssLink: string,
			state: 'loading' | 'complete' | 'failed' | 'unreachable',
		) {
			server.source(rssLink).olderPosts = state
		},
		/** The app's own last refresh failed with this code; no reader's cooldown. */
		setRefreshError(rssLink: string, error: string) {
			server.source(rssLink).refresh = { error }
		},
	}
}

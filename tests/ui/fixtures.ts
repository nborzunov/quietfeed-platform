import type { Page } from '@playwright/test'
import type {
	OpenedPost,
	NotificationItem,
	PostListOrder,
	SearchPiece,
	SearchRequest,
	SourceKind,
	TimelineFeed,
} from '../../packages/web/src/lib/api.ts'
import {
	comparePostListEntries,
	isInPostList,
	markAllAsRead,
	postList,
	type PostListEntry,
	type PostListScope,
} from '../../packages/api/src/domain/posts/postList.ts'
import {
	applyShortcutChange,
	resetShortcut,
	type CustomShortcuts,
} from '../../packages/api/src/domain/shortcuts/shortcutCatalog.ts'
import {
	finishesPlayback,
	type Playback,
} from '../../packages/api/src/domain/userPosts/playback.ts'
import { rawServerText } from './off-contract.ts'
import {
	TopicTree,
	type TopicNode,
} from '../../packages/api/src/domain/topics/topicTree.ts'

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
		/** Adds this many unread Posts to Increment, for paging. */
		extraPosts?: number
		/** Posts per list page (the API sends 50). */
		pageSize?: number
		/**
		 * Media Posts link to real players (bridges: YouTube, material: Spotify),
		 * with these saved positions by Post id.
		 */
		media?: Record<string, Playback>
		/** Topics at the start, and the Topic each Source link sits in. Default: none. */
		topics?: { topics: TopicNode[]; places?: Record<string, string> }
		/** Source links still loading their older Posts (`olderPosts: 'loading'`). */
		loadingOlderPosts?: string[]
		/** Source links whose older Posts failed or loaded the whole history. */
		olderPostsStates?: Record<string, 'failed' | 'complete'>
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
	/** The saved shortcuts, changed in place like the API would. */
	const shortcuts = { custom: { ...options.shortcuts } as CustomShortcuts }
	/** Shortcut API calls, as `METHOD /path body`. */
	const shortcutRequests: string[] = []
	const notifications = options.notifications ?? []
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
	const feeds: TimelineFeed[] = (
		[
			{
				rssLink: source,
				feedTitle: 'Increment',
				kind: 'posts',
				postCount: 3,
				unreadCount: 2,
			},
			{
				rssLink: 'https://worksinprogress.co/feed',
				feedTitle: 'Works in Progress',
				kind: 'posts',
				postCount: 1,
				unreadCount: 1,
			},
			{
				rssLink: 'https://youtube.com/channel/practical',
				feedTitle: 'Practical Engineering',
				kind: 'video',
				postCount: 1,
				unreadCount: 1,
			},
			{
				rssLink: 'https://spotify.com/show/material',
				feedTitle: 'Material Matters',
				kind: 'podcast',
				postCount: 1,
				unreadCount: 0,
			},
			...(options.startEmpty
				? [
						{
							rssLink: quietSource,
							feedTitle: 'Quiet Notes',
							kind: 'posts' as const,
							postCount: 0,
							unreadCount: 0,
						},
					]
				: []),
		] satisfies Omit<TimelineFeed, 'notify' | 'notifyEmail'>[]
	).map((feed) => ({
		...feed,
		notify: false,
		notifyEmail: false,
		lastFetchAt: new Date(+now - 7 * 60000).toISOString(),
		refresh: { manualAt: +now - 60000 },
		...(options.loadingOlderPosts?.includes(feed.rssLink)
			? { olderPosts: 'loading' as const }
			: {}),
		...(options.olderPostsStates?.[feed.rssLink]
			? { olderPosts: options.olderPostsStates[feed.rssLink] }
			: {}),
	}))
	const posts: OpenedPost[] = [
		{
			postId: 'craft',
			rssLink: source,
			title: 'The quiet craft of maintaining software',
			pubDate: '2026-11-19T08:00:00Z',
			read: false,
			favoriteAt: '2026-11-19T08:30:00Z',
			laterAt: '2026-11-18T08:30:00Z',
		},
		{
			postId: 'tools',
			rssLink: source,
			title: 'Building tools that last',
			pubDate: '2026-11-18T08:00:00Z',
			read: true,
			favoriteAt: '2026-11-18T08:30:00Z',
		},
		{
			postId: 'room',
			rssLink: source,
			title: 'Making room for the long view',
			pubDate: '2026-11-17T08:00:00Z',
			read: false,
		},
		{
			postId: 'progress',
			rssLink: feeds[1].rssLink,
			title: 'The patient work of building a city',
			pubDate: '2026-11-18T10:00:00Z',
			read: false,
			laterAt: '2026-11-19T08:30:00Z',
		},
		{
			postId: 'bridges',
			rssLink: feeds[2].rssLink,
			title: 'What keeps a bridge standing?',
			pubDate: '2026-11-18T09:00:00Z',
			read: false,
			favoriteAt: '2026-11-19T08:45:00Z',
			laterAt: '2026-11-17T08:30:00Z',
		},
		{
			postId: 'material',
			rssLink: feeds[3].rssLink,
			title: 'A conversation about making',
			pubDate: '2026-11-16T09:00:00Z',
			read: true,
			laterAt: '2026-11-16T08:30:00Z',
		},
		...Array.from({ length: options.extraPosts ?? 0 }, (_, index) => ({
			postId: `older-${String(index).padStart(3, '0')}`,
			rssLink: source,
			title: `Older field note ${index + 1}`,
			pubDate: new Date(+now - (3 + index) * 86_400_000).toISOString(),
			read: false,
		})),
	].map((post) => ({
		...post,
		postId:
			options.urlPostIds && post.postId === 'craft'
				? 'https://example.com/the-quiet-craft/'
				: post.postId,
		kind: feeds.find((feed) => feed.rssLink === post.rssLink)!.kind,
		sourceTitle: feeds.find((feed) => feed.rssLink === post.rssLink)!.feedTitle,
		subscribed: true,
		canSubscribe: false,
		link:
			options.media && post.postId === 'bridges'
				? 'https://www.youtube.com/watch?v=bridgesAbcd'
				: options.media && post.postId === 'material'
					? 'https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk'
					: 'https://example.com/article',
		...(options.media?.[post.postId]
			? { playback: options.media[post.postId] }
			: {}),
		contentSnippet:
			'Good tools make space for the work itself. A considered look at the systems we build and the people who maintain them.',
		content:
			options.articleContent ??
			'<p>Good tools make space for the work itself. The best interfaces help us stay with an idea.</p><h2>A little less friction</h2><p>Small details add up: a clear hierarchy, a considered rhythm, and controls that appear where they are needed.</p>',
	}))
	/** The Sources the reader follows. */
	const followed = new Set(
		options.startEmpty ? [] : feeds.map((feed) => feed.rssLink),
	)
	if (options.startEmpty)
		for (const post of posts)
			Object.assign(post, {
				read: true,
				favoriteAt: undefined,
				laterAt: undefined,
				subscribed: false,
			})
	for (const feed of feeds)
		if (options.notifying?.includes(feed.rssLink)) {
			feed.notify = true
			feed.notifyEmail = true
		}
	const settings = {
		timezone: 'Europe/Berlin' as string | null,
		channels: { email: !options.emailOff },
		digest: {
			enabled: false,
			frequency: 'daily',
			weekday: 5,
			time: '12:00',
			email: false,
		},
		search: { text: options.searchText ?? true },
	}
	/** The account's Topics, changed through the API's domain rules. */
	let topicTree = new TopicTree({
		userId: 'visual-review',
		topics: options.topics?.topics ?? [],
		subscriptions: (options.emptyFeeds || options.startEmpty ? [] : feeds).map(
			(feed, index) => ({
				rssLink: feed.rssLink,
				topicId: options.topics?.places?.[feed.rssLink] ?? null,
				position: index,
			}),
		),
	})
	let topicIds = 0
	let topicVersion = 0
	const revision = () => String(topicVersion).padStart(64, '0')
	/** Topic API calls, as `METHOD /path`. */
	const topicRequests: string[] = []
	const topicView = () => ({
		ok: true,
		tree: {
			revision: revision(),
			topics: topicTree.topics.map(({ id, parentId, name, position }) => ({
				id,
				parentId,
				name,
				position,
			})),
			subscriptions: topicTree.subscriptions.map(
				({ rssLink, topicId, position }) => ({ rssLink, topicId, position }),
			),
		},
	})
	const topicLinks = (topicId: string) => topicTree.subscriptionsUnder(topicId)
	let deleted = false
	/** Post ids of each Mark all as read, for its Undo. */
	const batches = new Map<string, string[]>()
	/** Reaching the end of a list, as `subscription <rssLink>` or `topic <id>`. */
	const listEndRequests: string[] = []
	/** Global searches the page asked for. */
	const searches: SearchRequest[] = []
	await page.route(
		(url) => isFixtureApiUrl(url, options.origin),
		async (route) => {
			const url = new URL(route.request().url())
			url.pathname = apiRoutePath(url)
			// No live stream in fixtures: the client falls back to polling.
			if (url.pathname === '/events') return route.abort()
			if (url.pathname.startsWith('/notifications')) {
				notificationRequests.push(
					`${route.request().method()} ${url.pathname}${url.search}`,
				)
				return route.fulfill({
					json: notificationResponse(
						notifications,
						url,
						route.request().postDataJSON?.() ?? {},
					),
				})
			}
			if (url.pathname.startsWith('/topics')) {
				const request = route.request()
				const body = request.postDataJSON?.() ?? {}
				const method = request.method()
				if (method !== 'GET') topicRequests.push(`${method} ${url.pathname}`)
				const id = decodeURIComponent(url.pathname.split('/')[2] ?? '')
				const newId = () => `topic-${++topicIds}`
				if (method === 'POST' && url.pathname === '/topics') {
					const createdId = newId()
					topicTree = topicTree.createTopic({
						id: createdId,
						name: body.name,
						parentId: body.parentId,
					})
					if (body.rssLink)
						topicTree = topicTree.moveSubscription(body.rssLink, {
							parentId: createdId,
						})
				} else if (method === 'PATCH')
					topicTree = topicTree.renameTopic(id, body.name)
				else if (url.pathname === '/topics/subscriptions/move')
					topicTree = topicTree.moveSubscription(body.rssLink, {
						parentId: body.parentId,
						index: body.index,
					})
				else if (url.pathname.endsWith('/move'))
					topicTree = topicTree.moveTopic(id, {
						parentId: body.parentId,
						index: body.index,
					})
				else if (method === 'DELETE') topicTree = topicTree.deleteTopic(id)
				else if (method === 'PUT') {
					if (body.revision !== revision())
						return route.fulfill({
							status: 409,
							json: { error: 'stale-topic-structure' },
						})
					topicTree = topicTree.restructure(body, newId)
				}
				if (method !== 'GET') topicVersion += 1
				return route.fulfill({ json: topicView() })
			}
			if (url.pathname.startsWith('/settings/shortcuts')) {
				const request = route.request()
				const action = decodeURIComponent(
					url.pathname.slice('/settings/shortcuts/'.length),
				)
				const body = request.postDataJSON?.() ?? {}
				if (request.method() !== 'GET')
					shortcutRequests.push(
						`${request.method()} ${url.pathname}${body.binding ? ` ${body.binding}` : ''}`,
					)
				if (request.method() === 'PUT') {
					const result = applyShortcutChange(
						shortcuts.custom,
						action,
						body.binding,
					)
					if (!result.ok)
						return route.fulfill({
							status: result.reason === 'conflict' ? 409 : 400,
							json: {
								error:
									result.reason === 'conflict'
										? 'shortcut-conflict'
										: 'invalid-shortcut',
								message: 'Refused',
								conflictWith:
									result.reason === 'conflict' ? result.conflictWith : '',
							},
						})
					shortcuts.custom = result.custom
				}
				if (request.method() === 'DELETE')
					shortcuts.custom = action
						? resetShortcut(shortcuts.custom, action)
						: {}
				return route.fulfill({ json: { ok: true, shortcuts } })
			}
			if (url.pathname.startsWith('/settings')) {
				const request = route.request()
				const body = request.postDataJSON?.() ?? {}
				if (url.pathname === '/settings/timezone')
					settings.timezone = body.timezone
				if (url.pathname === '/settings/channels')
					settings.channels.email = body.email
				if (url.pathname === '/settings/search') settings.search = body
				if (url.pathname === '/settings/digest')
					Object.assign(settings.digest, body)
				if (url.pathname === '/settings/subscriptions')
					return route.fulfill({
						json: {
							ok: true,
							subscriptions: [...feeds]
								.sort((a, b) => Number(b.notify) - Number(a.notify))
								.map((feed) => ({
									rssLink: feed.rssLink,
									feedTitle: feed.feedTitle,
									kind: feed.kind,
									notify: feed.notify,
									email: feed.notifyEmail,
								})),
						},
					})
				if (url.pathname === '/settings/subscriptions/notify') {
					const feed = feeds.find((feed) => feed.rssLink === body.rssLink)!
					if (body.notify !== undefined) {
						if (body.notify && !feed.notify && body.email === undefined)
							feed.notifyEmail = settings.channels.email
						feed.notify = body.notify
					}
					if (body.email !== undefined) feed.notifyEmail = body.email
					return route.fulfill({
						json: {
							ok: true,
							subscription: {
								rssLink: feed.rssLink,
								feedTitle: feed.feedTitle,
								kind: feed.kind,
								notify: feed.notify,
								email: feed.notifyEmail,
							},
						},
					})
				}
				if (url.pathname === '/settings/subscriptions/notify/disable-all') {
					const disabled = feeds.filter((feed) => feed.notify).length
					for (const feed of feeds) feed.notify = false
					return route.fulfill({ json: { ok: true, disabled } })
				}
				return route.fulfill({ json: { ok: true, settings } })
			}
			if (url.pathname === '/auth/sign-in/request')
				return route.fulfill({ json: { ok: true } })
			if (url.pathname === '/account/export/subscriptions')
				return route.fulfill({
					headers: {
						'content-type': 'text/x-opml; charset=utf-8',
						'content-disposition':
							'attachment; filename="media-crawler-subscriptions-2026-11-19.opml"',
					},
					body: '<?xml version="1.0" encoding="UTF-8"?><opml version="2.0"/>',
				})
			if (url.pathname === '/account/export')
				return route.fulfill({
					headers: {
						'content-disposition':
							'attachment; filename="media-crawler-export-2026-11-19.json"',
					},
					json: { formatVersion: 3, sections: {} },
				})
			if (
				url.pathname === '/account' &&
				route.request().method() === 'DELETE'
			) {
				const body = route.request().postDataJSON()
				if (body.confirmation.trim().toLowerCase() !== 'reader@local.test')
					return route.fulfill({
						status: 400,
						json: { error: 'not-confirmed' },
					})
				deleted = true
				return route.fulfill({ json: { ok: true } })
			}
			if (url.pathname === '/auth/me' && (options.signedOut || deleted))
				return route.fulfill({ status: 401, json: { error: 'signed-out' } })
			if (url.pathname === '/auth/me')
				return route.fulfill({
					json: {
						id: 'visual-review',
						email: 'reader@local.test',
						searchEnabled: options.search ?? false,
						searchText: settings.search.text,
					},
				})
			if (url.pathname.startsWith('/feed/posts') && options.failItems)
				return route.fulfill(
					rawServerText({
						status: 503,
						json: { error: 'unavailable', message: 'Raw server text' },
					}),
				)
			if (url.pathname === '/feed/items/playback') {
				const body = route.request().postDataJSON()
				const post = posts.find((post) => post.postId === body.postId)!
				const playback = { position: body.position, duration: body.duration }
				playbackRequests.push(
					`${body.postId} ${body.position}/${body.duration}`,
				)
				// The API's rule: crossing about 90% reads the Post.
				const finished = !post.read && finishesPlayback(post.playback, playback)
				if (finished) post.read = true
				post.playback = playback
				return route.fulfill({
					json: {
						ok: true,
						postId: post.postId,
						read: post.read,
						finished,
						playback,
					},
				})
			}
			if (
				url.pathname === '/feed/items/read' ||
				url.pathname === '/feed/items/collection'
			) {
				const body = route.request().postDataJSON()
				const post = posts.find((post) => post.postId === body.postId)!
				if (url.pathname.endsWith('/read')) {
					post.read = typeof body.read === 'boolean' ? body.read : !post.read
					return route.fulfill({
						json: { ok: true, postId: post.postId, read: post.read },
					})
				}
				const key = body.collection === 'favorite' ? 'favoriteAt' : 'laterAt'
				post[key] = post[key] ? undefined : now.toISOString()
				return route.fulfill({
					json: {
						ok: true,
						postId: post.postId,
						favoriteAt: post.favoriteAt,
						laterAt: post.laterAt,
					},
				})
			}
			const listed = () =>
				(options.emptyPosts
					? []
					: posts.filter((post) => followed.has(post.rssLink))
				).map((post) =>
					options.noContent
						? { ...post, content: '', contentSnippet: '' }
						: post,
				)
			if (url.pathname === '/search/posts') {
				const search: SearchRequest = route.request().postDataJSON()
				searches.push(search)
				return route.fulfill({
					json: searchResponse(
						posts.filter(
							(post) =>
								followed.has(post.rssLink) || post.favoriteAt || post.laterAt,
						),
						search,
						settings.search.text,
						options.pageSize ?? 50,
					),
				})
			}
			if (url.pathname === '/feed/post') {
				const post = listed().find(
					(post) => post.postId === url.searchParams.get('postId'),
				)
				return post
					? route.fulfill({ json: { ok: true, post } })
					: route.fulfill({
							status: 404,
							json: { error: 'post-not-found' },
						})
			}
			if (url.pathname === '/feed/posts/end') {
				const body = route.request().postDataJSON()
				listEndRequests.push(
					body.list === 'topic'
						? `topic ${body.topicId}`
						: `subscription ${body.rssLink}`,
				)
				const links =
					body.list === 'topic' ? topicLinks(body.topicId) : [body.rssLink]
				return route.fulfill({
					json: {
						ok: true,
						loading: feeds
							.filter(
								(feed) =>
									links.includes(feed.rssLink) && feed.olderPosts === 'loading',
							)
							.map((feed) => feed.rssLink),
					},
				})
			}
			if (url.pathname === '/feed/posts') {
				const list = fixtureList(url.searchParams, topicLinks)
				const matching = listed()
					.filter((post) => isInPostList(list, entryOf(post)))
					.sort((a, b) =>
						comparePostListEntries(list.order)(entryOf(a), entryOf(b)),
					)
				const start = Number(url.searchParams.get('cursor') ?? 0)
				const end = start + (options.pageSize ?? 50)
				const first = !url.searchParams.has('cursor')
				const unfiltered = postList({ userId: 'u', scope: list.scope })
				const shown = matching.slice(start, end)
				return route.fulfill({
					json: {
						ok: true,
						posts: shown.map(({ content: _content, ...post }) => post),
						nextCursor: end < matching.length ? String(end) : null,
						// The cursor is an offset: Posts stored later sort after it.
						endCursor:
							shown.length > 0 || !first ? String(start + shown.length) : null,
						...(first
							? {
									foundBefore: now.toISOString(),
									count: matching.length,
									listCount: listed().filter((post) =>
										isInPostList(unfiltered, entryOf(post)),
									).length,
								}
							: {}),
					},
				})
			}
			if (url.pathname === '/feed/posts/read') {
				const body = route.request().postDataJSON()
				const params = new URLSearchParams()
				for (const [key, value] of Object.entries(body))
					if (typeof value === 'string') params.set(key, value)
				if (body.favorites) params.set('favorites', '1')
				const marking = markAllAsRead(
					fixtureList(params, topicLinks),
					new Date(body.foundBefore),
				)
				const marked = posts.filter((post) => marking.covers(entryOf(post)))
				for (const post of marked) post.read = true
				const batchId = `batch-${batches.size + 1}`
				batches.set(
					batchId,
					marked.map((post) => post.postId),
				)
				return route.fulfill({
					json: { ok: true, batchId, count: marked.length },
				})
			}
			if (url.pathname === '/feed/posts/unread') {
				const body = route.request().postDataJSON()
				const ids = batches.get(body.batchId) ?? []
				batches.delete(body.batchId)
				const restored = posts.filter(
					(post) => ids.includes(post.postId) && post.read,
				)
				for (const post of restored) post.read = false
				return route.fulfill({
					json: { ok: true, count: restored.length },
				})
			}
			if (url.pathname === '/feed/unread-total')
				return route.fulfill({
					json: {
						ok: true,
						unreadTotal:
							options.unreadTotal ??
							(options.emptyPosts ? 0 : posts.filter((p) => !p.read).length),
					},
				})
			if (
				options.startEmpty &&
				route.request().method() === 'POST' &&
				(url.pathname === '/feed/preview' || url.pathname === '/feed')
			) {
				const link = route.request().postDataJSON().rawRssLink
				const feed = feeds.find((feed) => feed.rssLink === link)!
				if (url.pathname === '/feed/preview')
					return route.fulfill({
						json: {
							ok: true,
							rssLink: feed.rssLink,
							feedTitle: feed.feedTitle,
							kind: feed.kind,
							posts: posts
								.filter((post) => post.rssLink === link)
								.slice(0, 3)
								.map(
									({ postId, title = '', link, pubDate, contentSnippet }) => ({
										postId,
										title,
										link,
										pubDate,
										contentSnippet,
									}),
								),
						},
					})
				followed.add(link)
				feed.subscribedAt = now.toISOString()
				for (const post of posts)
					if (post.rssLink === link) post.subscribed = true
				return route.fulfill({ json: { ok: true, rssLink: link } })
			}
			if (route.request().method() === 'DELETE' && url.pathname === '/feed') {
				const link = url.searchParams.get('rawRssLink')!
				followed.delete(link)
				return route.fulfill({ json: { ok: true, rssLink: link } })
			}
			if (url.pathname === '/feed')
				return route.fulfill({
					json: {
						ok: true,
						feeds: options.emptyFeeds
							? []
							: feeds
									.filter((feed) => followed.has(feed.rssLink))
									.map((feed) => ({
										...feed,
										// Counts follow read state, as the API's do.
										unreadCount: posts.filter(
											(post) => post.rssLink === feed.rssLink && !post.read,
										).length,
									})),
					},
				})
			return route.fulfill({
				status: 404,
				json: { error: 'not-found' },
			})
		},
	)
	return {
		notificationRequests,
		shortcutRequests,
		shortcuts,
		playbackRequests,
		topicRequests,
		topics: () => topicTree,
		listEndRequests,
		searches,
		/** A page of older Posts arrives: read, published before every other Post. */
		storeOlderPosts(rssLink: string, count: number) {
			const feed = feeds.find((entry) => entry.rssLink === rssLink)!
			const known = posts.filter((post) => post.rssLink === rssLink).length
			for (let index = 0; index < count; index++)
				posts.push({
					...posts.find((post) => post.rssLink === rssLink)!,
					postId: `${feed.feedTitle}-older-${known + index}`,
					title: `${feed.feedTitle} from the archive ${known + index}`,
					pubDate: new Date(
						Date.parse('2025-01-01T00:00:00Z') - (known + index) * 86_400_000,
					).toISOString(),
					read: true,
					favoriteAt: undefined,
					laterAt: undefined,
				})
			feed.postCount += count
		},
		/** The Source publishes a Post: it arrives unread. */
		publish(rssLink: string, title: string) {
			const feed = feeds.find((entry) => entry.rssLink === rssLink)!
			posts.push({
				...posts[0],
				postId: `published-${posts.length}`,
				rssLink,
				title,
				kind: feed.kind,
				sourceTitle: feed.feedTitle,
				pubDate: new Date(+now + 60_000).toISOString(),
				read: false,
				favoriteAt: undefined,
				laterAt: undefined,
				subscribed: true,
			})
			feed.postCount += 1
			feed.latestPostAt = new Date(+now + 60_000).toISOString()
		},
		/** The Source's older Posts finished loading. */
		finishOlderPosts(rssLink: string) {
			feeds.find((feed) => feed.rssLink === rssLink)!.olderPosts = 'complete'
		},
		/** The Source's older-Posts load is now in this state (a retry moved it on). */
		setOlderPosts(rssLink: string, state: 'loading' | 'complete' | 'failed') {
			feeds.find((feed) => feed.rssLink === rssLink)!.olderPosts = state
		},
	}
}

/** A fixture Post as the API's list rules read it. */
function entryOf(post: OpenedPost): PostListEntry {
	return {
		id: post.postId,
		rssLink: post.rssLink,
		title: post.title ?? '',
		kind: post.kind,
		...(post.pubDate ? { publishedAt: new Date(post.pubDate) } : {}),
		read: post.read,
		...(post.favoriteAt ? { favoriteAt: new Date(post.favoriteAt) } : {}),
		...(post.laterAt ? { laterAt: new Date(post.laterAt) } : {}),
		subscribed: post.subscribed,
	}
}

/** The list a `/feed/posts` query names, through the API's domain rules. */
function fixtureList(
	params: URLSearchParams,
	topicLinks: (topicId: string) => string[] = () => [],
) {
	const name = params.get('list')
	const topicId = params.get('topicId') ?? ''
	const scope: PostListScope =
		name === 'subscription'
			? { list: 'subscription', rssLink: params.get('rssLink') ?? '' }
			: name === 'topic'
				? { list: 'topic', topicId, rssLinks: topicLinks(topicId) }
				: { list: (name ?? 'new') as 'new' | 'favorite' | 'later' }
	return postList({
		userId: 'u',
		scope,
		order: (params.get('order') ?? undefined) as PostListOrder | undefined,
		filters: {
			kind: (params.get('kind') ?? undefined) as SourceKind | undefined,
			search: params.get('search') ?? undefined,
			unreadOnly: params.get('unread') === '1',
			favoritesOnly: params.get('favorites') === '1',
			rssLink: params.get('source') ?? undefined,
		},
	})
}

/**
 * Global search over the fixture Posts, much simpler than the API's: every word
 * must be somewhere in the title or the text. When none is, a title that shares
 * a word's first three letters counts as similar.
 */
function searchResponse(
	posts: OpenedPost[],
	search: SearchRequest,
	searchText: boolean,
	pageSize: number,
) {
	const words = search.q.toLowerCase().split(/\s+/).filter(Boolean)
	const textOf = (post: OpenedPost) =>
		searchText ? post.content.replace(/<[^>]+>/g, ' ') : ''
	const has = (post: OpenedPost, word: string) =>
		`${post.title} ${textOf(post)}`.toLowerCase().includes(word)
	const visible = posts.filter(
		(post) =>
			(!search.kind || post.kind === search.kind) &&
			(!search.source || post.rssLink === search.source),
	)
	const exact = visible.filter((post) => words.every((word) => has(post, word)))
	const matches =
		exact.length > 0
			? exact
			: visible.filter((post) =>
					words.some((word) =>
						post.title?.toLowerCase().includes(word.slice(0, 3)),
					),
				)
	const inTitle = (post: OpenedPost) =>
		words.some((word) => post.title?.toLowerCase().includes(word))
	const newest = (a: OpenedPost, b: OpenedPost) =>
		Date.parse(b.pubDate) - Date.parse(a.pubDate)
	matches.sort(
		search.order === 'newest'
			? newest
			: search.order === 'oldest'
				? (a, b) => newest(b, a)
				: (a, b) => Number(inTitle(b)) - Number(inTitle(a)) || newest(a, b),
	)
	const start = Number(search.cursor ?? 0)
	const end = start + Math.min(search.limit ?? 50, pageSize)
	return {
		ok: true,
		results: matches
			.slice(start, end)
			.map(({ content: _content, ...post }) => ({
				post,
				title: marked(post.title ?? '', words),
				excerpt: searchText
					? marked(post.contentSnippet.slice(0, 180), words)
					: [],
			})),
		nextCursor: end < matches.length ? String(end) : null,
		count: matches.length,
		approximate: exact.length === 0 && matches.length > 0,
	}
}

/** Text as the API's pieces, with the searched words as hits. */
function marked(text: string, words: string[]): SearchPiece[] {
	if (words.length === 0) return [{ text, hit: false }]
	const pattern = words
		.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
		.join('|')
	return text
		.split(new RegExp(`(${pattern})`, 'i'))
		.map((piece, index) => ({ text: piece, hit: index % 2 === 1 }))
		.filter((piece) => piece.text !== '')
}

/** The notification routes over `items`, which they mark read in place. */
function notificationResponse(
	items: NotificationItem[],
	url: URL,
	body: { postId?: string },
) {
	const readAt = now.toISOString()
	const unreadCount = () => items.filter((item) => item.readAt === null).length
	if (url.pathname === '/notifications/unread-count')
		return { ok: true, unreadCount: unreadCount() }
	if (url.pathname === '/notifications/read-by-post') {
		let marked = 0
		for (const item of items)
			if (
				item.type === 'new_post' &&
				item.readAt === null &&
				item.post.postId === body.postId
			) {
				item.readAt = readAt
				marked++
			}
		return { ok: true, marked, unreadCount: unreadCount() }
	}
	if (url.pathname === '/notifications/read-all') {
		const marked = items.filter((item) => item.readAt === null).length
		for (const item of items) item.readAt ??= readAt
		return { ok: true, marked, unreadCount: 0 }
	}
	const read = url.pathname.match(/^\/notifications\/([^/]+)\/read$/)
	if (read) {
		const item = items.find(
			(item) => item.notificationId === decodeURIComponent(read[1]),
		)!
		item.readAt ??= readAt
		return {
			ok: true,
			notificationId: item.notificationId,
			readAt: item.readAt,
			unreadCount: unreadCount(),
		}
	}
	const start = Number(url.searchParams.get('cursor') ?? 0)
	const end = start + Number(url.searchParams.get('limit') ?? 20)
	return {
		ok: true,
		notifications: items.slice(start, end),
		unreadCount: url.searchParams.has('cursor') ? undefined : unreadCount(),
		nextCursor: end < items.length ? String(end) : null,
	}
}

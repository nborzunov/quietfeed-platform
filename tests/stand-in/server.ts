import { createHash } from 'node:crypto'
import { InvalidSearchCursor, searchPage } from './search.ts'
import type {
	DigestSettings,
	NotificationItem,
	OlderPostsState,
	OpenedPost,
	PostSummary,
	PushDeviceView,
	RefreshState,
	SearchRequest,
	SourceKind,
	TimelineFeed,
} from '../../packages/web/src/lib/api.ts'
import type {
	EventPayloadName,
	EventPayloads,
} from '../../packages/api/src/domain/events/payloads.ts'
import {
	MAX_MUTE_RULES,
	MuteRule,
	muteReasonFor,
	InvalidMuteRule,
	normalized,
	type MutePlace,
	type MuteReason,
	type MuteScope,
	type MuteText,
} from '../../packages/api/src/domain/muting/muteRule.ts'
import {
	CannotMarkListRead,
	comparePostListEntries,
	comparePostListPositions,
	InvalidPostList,
	isInPostList,
	markAllAsRead,
	POST_PAGE_SIZE,
	positionOf,
	postList,
	type PostListEntry,
	type PostListFilters,
	type PostListOrder,
	type PostListPosition,
	type PostListScope,
} from '../../packages/api/src/domain/posts/postList.ts'
import { playbackState } from '../../packages/api/src/domain/userPosts/playback.ts'
import {
	applyShortcutChange,
	isShortcutActionId,
	resetShortcut,
	type CustomShortcuts,
} from '../../packages/api/src/domain/shortcuts/shortcutCatalog.ts'
import {
	carriesShortPosts,
	isYoutubeLink,
	partialHistoryOf,
} from '../../packages/api/src/domain/sources/sourceLink.ts'
import { applyNotifyChange } from '../../packages/api/src/domain/subscriptions/notifyChange.ts'
import {
	InvalidTopic,
	StaleTopicStructure,
	SubscriptionNotPlaced,
	TopicNotFound,
	TopicTree,
	type TopicNode,
} from '../../packages/api/src/domain/topics/topicTree.ts'
import {
	finishesPlayback,
	keepsPlayback,
	type Playback,
} from '../../packages/api/src/domain/userPosts/playback.ts'
import {
	PUSH_KEY,
	READER,
	type ApiEvent,
	type ApiUnderTest,
	type World,
} from '../../packages/api/src/test/webBehaviour/world.ts'

/*
 * The one stand-in for the API in the web suites: the browser specs reach it
 * through `page.route` (`tests/ui/fixtures.ts`), the reader session's tests
 * through `fetch` (`session.test.ts`). It holds one reader's state in memory and
 * answers as the real routes do, running the API's own domain rules wherever
 * they load without a build step.
 *
 * Nothing here is right because it is written here: the scenarios in
 * `packages/api/src/test/webBehaviour/` run against this server and against the
 * real routes on PostgreSQL, and fail when the two differ. Add a scenario there
 * before adding or changing a rule here.
 *
 * Every runtime import must be a `.ts` file that itself imports nothing: plain
 * Node loads this file, and cannot resolve the API's `.js` specifiers.
 */

type SourceRow = {
	rssLink: string
	title?: string
	kind?: SourceKind
	/** Read by a crawl or preview at least once. */
	fetched: boolean
	/** Nothing the API can read answers at this link. */
	unreadable?: boolean
	lastFetchAt?: string
	refresh: RefreshState
	olderPosts?: OlderPostsState
}

export type PostRow = {
	postId: string
	rssLink: string
	title: string
	link: string
	/** Absent for an undated Post. */
	publishedAt?: string
	contentSnippet: string
	content: string
	/** An RSS podcast episode's audio file. */
	audioUrl?: string
	lengthSeconds?: number
	/** The article on the Post's page, which its feed only sums up. */
	article?: string
	fullArticle?: true
	foundAt?: string
	/** Published by the Source, not stored by a crawl or refresh yet. */
	waiting: boolean
	read: boolean
	favoriteAt?: string
	laterAt?: string
	playback?: Playback
	/** The Mark all as read (or muting) that read it, for Undo. */
	readBatch?: string
	/** Why it is muted for the reader. */
	mute?: MuteReason
}

type SubscriptionRow = {
	rssLink: string
	subscribedAt: string
	/** An ended Subscription keeps its Notify choices and place. */
	removedAt?: string
	notify: boolean
	notifyEmail: boolean
	notifyPush: boolean
	topicId: string | null
	position: number
	hideShorts?: boolean
}

export type StandInRequest = {
	method: string
	/** The API route path, without the web client's `/api`. */
	path: string
	query?: URLSearchParams
	body?: unknown
}

export type StandInAnswer = {
	status: number
	/** The JSON body, or a file's text. */
	json?: unknown
	body?: string
	headers?: Record<string, string>
}

/** A failure the API answers with its status and code. */
class Refusal extends Error {
	readonly status: number
	readonly body: { error: string; conflictWith?: string }
	constructor(status: number, error: string, extra = {}) {
		super(error)
		this.status = status
		this.body = { error, ...extra }
	}
}
const notSubscribed = () => new Refusal(400, 'not-subscribed')
const invalidRequest = () => new Refusal(400, 'invalid-request')

/** The domain errors the API maps to a status and code (`api/errors.ts`). */
const DOMAIN_REFUSALS = [
	[InvalidPostList, 400, 'invalid-request'],
	[CannotMarkListRead, 400, 'invalid-request'],
	[TopicNotFound, 404, 'topic-not-found'],
	[InvalidTopic, 400, 'invalid-topic'],
	[SubscriptionNotPlaced, 400, 'not-subscribed'],
	[StaleTopicStructure, 409, 'stale-topic-structure'],
	[InvalidSearchCursor, 400, 'invalid-cursor'],
	[InvalidMuteRule, 400, 'invalid-mute-rule'],
] as const

function refusalOf(error: unknown): Refusal | undefined {
	if (error instanceof Refusal) return error
	for (const [type, status, code] of DOMAIN_REFUSALS)
		if (error instanceof type) return new Refusal(status, code)
	return undefined
}

/** How long a reader's refresh keeps the next one from fetching (`RefreshPolicy`). */
const REFRESH_COOLDOWN_MS = 5 * 60_000
const NEXT_CRAWL_MS = 15 * 60_000
const FAILED_CRAWL_MS = 5 * 60_000
/** A preview of a Source read longer ago than this reads it again (`Source.isStale`). */
const FRESH_FOR_MS = 15 * 60_000
/** More new Posts than this become one Notification. */
const BURST_THRESHOLD = 3

// Each route reads its own fields; the contracts type what the web client sends.
type Body = Record<string, never>
type Input = { params: string[]; query: URLSearchParams; body: Body }
type Handler = (input: Input) => unknown

export class StandInServer {
	readonly user: { id: string; email: string }
	signedIn = true
	/** Global search is on. */
	searchEnabled = false
	sources: SourceRow[] = []
	posts: PostRow[] = []
	/** Active and ended, in the order they were first made. */
	subscriptions: SubscriptionRow[] = []
	/** The reader's Mute rules, oldest first. */
	muteRules: MuteRule[] = []
	/** The Notification feed as the API lists it. */
	notifications: NotificationItem[] = []
	shortcuts: { custom: CustomShortcuts } = { custom: {} }
	settings = {
		timezone: null as string | null,
		// `push` is null while the server has no push keys.
		channels: { email: true, push: false as boolean | null },
		digest: {
			enabled: false,
			frequency: 'daily',
			weekday: 5,
			time: '12:00',
			email: false,
			push: false,
		} as DigestSettings,
		search: { text: true },
	}
	/** Browsers registered for Push. */
	pushDevices: PushDeviceView[] = []
	/** What the API reads from the User-Agent of the browser that registers. */
	deviceNames: Pick<PushDeviceView, 'browser' | 'os'> = {
		browser: null,
		os: null,
	}
	/** Posts per list page; the API sends 50. */
	pageSize = POST_PAGE_SIZE
	/** Every live event published so far. */
	readonly published: ApiEvent[] = []

	#topics: TopicNode[] = []
	#listeners = new Set<(event: ApiEvent) => void>()
	#ids = new Map<string, number>()
	#clock: () => number
	#lastMoment = 0

	constructor(
		user: { id: string; email: string },
		clock: () => number = Date.now,
	) {
		this.user = user
		this.#clock = clock
	}

	/** Every moment is later than the one before, also while the clock stands still. */
	now(): string {
		this.#lastMoment = Math.max(this.#clock(), this.#lastMoment + 1)
		return new Date(this.#lastMoment).toISOString()
	}

	/** Answers one request, as the API's routes would. */
	answer(request: StandInRequest): StandInAnswer {
		const { method, path, query = new URLSearchParams() } = request
		const body = (request.body ?? {}) as Body
		try {
			const [handler, params] = this.#route(method, path)
			if (!this.signedIn && !path.startsWith('/auth/sign-'))
				throw new Refusal(401, 'signed-out')
			if (path.startsWith('/feed')) {
				const named =
					method === 'GET' || method === 'DELETE'
						? query.get('userId')
						: body['userId']
				if (named !== this.user.id) throw new Refusal(403, 'forbidden')
			}
			const answer = handler({ params, query, body })
			return answer instanceof File
				? answer.answer
				: { status: 200, json: answer }
		} catch (error) {
			const refusal = refusalOf(error)
			if (!refusal) throw error
			return { status: refusal.status, json: refusal.body }
		}
	}

	/** Calls `listener` for every live event the API would publish. */
	onEvent(listener: (event: ApiEvent) => void): () => void {
		this.#listeners.add(listener)
		return () => this.#listeners.delete(listener)
	}

	#publish<N extends EventPayloadName>(name: N, payload: EventPayloads[N]) {
		const event = { name, payload } as ApiEvent
		this.published.push(event)
		for (const listener of [...this.#listeners]) listener(event)
	}

	#newId(prefix: string) {
		const id = (this.#ids.get(prefix) ?? 0) + 1
		this.#ids.set(prefix, id)
		return `${prefix}-${id}`
	}

	// Sources and Subscriptions

	follows(rssLink: string): boolean {
		return this.#activeSubscription(rssLink) !== undefined
	}

	#activeSubscription(rssLink: string) {
		return this.subscriptions.find(
			(row) => row.rssLink === rssLink && !row.removedAt,
		)
	}

	#active() {
		return this.subscriptions.filter((row) => !row.removedAt)
	}

	source(rssLink: string): SourceRow {
		const source = this.sources.find((entry) => entry.rssLink === rssLink)
		if (!source) throw new Error(`The stand-in has no Source ${rssLink}`)
		return source
	}

	/** Every active Subscription, as `GET /feed` lists it. */
	feeds(): TimelineFeed[] {
		return this.#active().map((row) => {
			const source = this.source(row.rssLink)
			const posts = this.#stored().filter(
				(post) => post.rssLink === row.rssLink,
			)
			const latest = posts
				.flatMap((post) =>
					post.publishedAt ? [Date.parse(post.publishedAt)] : [],
				)
				.sort((a, b) => b - a)[0]
			return {
				rssLink: row.rssLink,
				feedTitle: source.title,
				kind: source.kind,
				lastFetchAt: source.lastFetchAt,
				refresh: { ...source.refresh },
				latestPostAt:
					latest === undefined ? undefined : new Date(latest).toISOString(),
				subscribedAt: row.subscribedAt,
				postCount: posts.length,
				unreadCount: this.#unreadIn(row.rssLink),
				notify: row.notify,
				notifyEmail: row.notifyEmail,
				notifyPush: row.notifyPush,
				olderPosts: source.olderPosts,
				partialHistory: partialHistoryOf(row.rssLink),
				hideShorts: holdsShorts(row.rssLink) ? !!row.hideShorts : undefined,
			}
		})
	}

	#subscribe(rssLink: string) {
		const source = this.sources.find((entry) => entry.rssLink === rssLink)
		if (!source?.fetched) throw new Refusal(409, 'preview-required')
		const row = this.subscriptions.find((entry) => entry.rssLink === rssLink)
		if (row && !row.removedAt) throw new Refusal(409, 'already-subscribed')
		const subscribedAt = this.now()
		// The Source's Posts keep the reader's state: read, unless they changed it.
		if (row) {
			row.removedAt = undefined
			row.subscribedAt = subscribedAt
		} else this.follow({ rssLink, subscribedAt })
		return { ok: true, rssLink }
	}

	/** Adds a Subscription at the end of the root level, unless told where. */
	follow(row: Partial<SubscriptionRow> & { rssLink: string }) {
		const atRoot = this.#active().filter((entry) => entry.topicId === null)
		this.subscriptions.push({
			subscribedAt: this.now(),
			notify: false,
			notifyEmail: false,
			notifyPush: false,
			topicId: null,
			position: Math.max(-1, ...atRoot.map((entry) => entry.position)) + 1,
			...row,
		})
	}

	#unsubscribe(rssLink: string) {
		const row = this.#activeSubscription(rssLink)
		if (!row) throw notSubscribed()
		row.removedAt = this.now()
		return { ok: true, rssLink }
	}

	#preview(rssLink: string) {
		let source = this.sources.find((entry) => entry.rssLink === rssLink)
		if (!source) {
			source = { rssLink, fetched: false, unreadable: true, refresh: {} }
			this.sources.push(source)
		}
		const age = Date.parse(this.now()) - Date.parse(source.lastFetchAt ?? '')
		if (!(age < FRESH_FOR_MS)) this.#fetch(source)
		const posts = this.#stored().filter((post) => post.rssLink === rssLink)
		const time = (post: PostRow) =>
			Date.parse(post.publishedAt ?? '') || -Infinity
		return {
			ok: true,
			rssLink,
			feedTitle: source.title,
			kind: source.kind,
			lastFetchAt: source.lastFetchAt,
			posts: posts
				.sort((a, b) => time(b) - time(a) || (a.postId < b.postId ? -1 : 1))
				.map((post) => ({
					postId: post.postId,
					title: post.title,
					link: post.link,
					pubDate: pubDate(post),
					contentSnippet: post.contentSnippet,
				})),
		}
	}

	#refresh(rssLink: string) {
		if (!this.follows(rssLink)) throw notSubscribed()
		const source = this.source(rssLink)
		this.#fetch(source)
		return {
			ok: true,
			lastFetchAt: source.lastFetchAt,
			refresh: { ...source.refresh },
		}
	}

	/** A preview or a reader's refresh reads the Source, unless one just did. */
	#fetch(source: SourceRow) {
		const { rssLink } = source
		const startedAt = Date.parse(this.now())
		const { manualAt = -Infinity, dueAt } = source.refresh
		if (startedAt < manualAt + REFRESH_COOLDOWN_MS) {
			if (source.unreadable) throw new Refusal(422, 'source-unavailable')
			return
		}
		source.refresh = { ...source.refresh, manualAt: startedAt }
		const announce = (status: 'refreshing' | 'succeeded' | 'failed') =>
			this.#publish('source.refreshState', {
				rssLink,
				status,
				refresh: { ...source.refresh },
				...(source.lastFetchAt ? { lastFetchAt: source.lastFetchAt } : {}),
			})
		announce('refreshing')
		if (source.unreadable) {
			source.refresh = {
				manualAt: startedAt,
				dueAt: startedAt + FAILED_CRAWL_MS,
				error: 'source-unavailable',
			}
			announce('failed')
			throw new Refusal(422, 'not-a-feed')
		}
		const arrived = this.#store(source)
		source.fetched = true
		source.lastFetchAt = this.now()
		source.refresh = {
			manualAt: startedAt,
			dueAt: arrived.length > 0 || !dueAt ? startedAt + NEXT_CRAWL_MS : dueAt,
		}
		announce('succeeded')
		this.#announceArrived(source, arrived)
	}

	/** The scheduled crawl reads the Source: its waiting Posts arrive. */
	crawl(rssLink: string) {
		const source = this.source(rssLink)
		this.#announceArrived(source, this.#store(source))
	}

	/** Stores the waiting Posts: unread for a reader who follows the Source. */
	#store(source: SourceRow): PostRow[] {
		const arrived = this.posts.filter(
			(post) => post.waiting && post.rssLink === source.rssLink,
		)
		const foundAt = this.now()
		for (const post of arrived) {
			post.waiting = false
			post.foundAt = foundAt
			const subscription = this.#activeSubscription(source.rssLink)
			post.mute = subscription && this.#muteReason(subscription, post)
			post.read = !subscription || !!post.mute
		}
		return arrived
	}

	#announceArrived({ rssLink, title, kind }: SourceRow, stored: PostRow[]) {
		const subscription = this.#activeSubscription(rssLink)
		// A muted Post arrives without a word.
		const arrived = stored.filter((post) => !post.mute)
		if (!subscription || arrived.length === 0) return
		const created: NotificationItem[] = []
		if (subscription.notify) {
			const base = () => ({
				notificationId: this.#newId('notification'),
				createdAt: this.now(),
				readAt: null,
				source: { rssLink, feedTitle: title, kind },
			})
			if (arrived.length > BURST_THRESHOLD)
				created.push({
					...base(),
					type: 'new_posts_burst',
					postCount: arrived.length,
				})
			else
				for (const { postId, title, link } of arrived)
					created.push({
						...base(),
						type: 'new_post',
						post: { postId, title, link },
					})
			this.notifications.push(...created)
			this.notificationSequence += 1
		}
		this.#publish('posts.discovered', {
			userId: this.user.id,
			rssLink,
			postIds: arrived.map((post) => post.postId),
		})
		this.#publishUnread([rssLink])
		for (const { notificationId, type, createdAt } of created)
			this.#publish('notification.created', {
				userId: this.user.id,
				notificationId,
				type,
				createdAt,
			})
		if (created.length > 0) this.#publishUnreadNotifications()
	}

	// Posts

	#stored() {
		return this.posts.filter((post) => !post.waiting)
	}

	/** Unread Posts of active Subscriptions: the Subscriptions badge. */
	unreadTotal(): number {
		return this.#stored().filter(
			(post) => !post.read && this.follows(post.rssLink),
		).length
	}

	#unreadIn(rssLink: string): number {
		return this.#stored().filter(
			(post) => !post.read && post.rssLink === rssLink,
		).length
	}

	/** Global search over active Subscriptions, Favorites and Later. */
	#search(search: SearchRequest) {
		const visible = this.#stored().filter(
			(post) =>
				(this.follows(post.rssLink) || post.favoriteAt || post.laterAt) &&
				(!search.kind || this.source(post.rssLink).kind === search.kind) &&
				(!search.source || post.rssLink === search.source),
		)
		const { found, ...page } = searchPage(visible, search, {
			inText: this.settings.search.text,
			pageSize: this.pageSize,
		})
		return {
			ok: true,
			results: found.map(({ post, ...hit }) => ({
				post: this.summary(post),
				...hit,
			})),
			...page,
		}
	}

	#publishUnread(rssLinks: string[]) {
		this.#publish('unread.changed', {
			userId: this.user.id,
			kind: 'posts',
			unreadTotal: this.unreadTotal(),
			sources: rssLinks.map((rssLink) => ({
				rssLink,
				unreadCount: this.#unreadIn(rssLink),
			})),
		})
	}

	/**
	 * A Post in the reader's feed: they follow its Source, followed it when the
	 * Post was found, or changed its state from the default.
	 */
	#postOf(postId: string): PostRow {
		const post = this.#stored().find((entry) => entry.postId === postId)
		const subscription = this.subscriptions.find(
			(row) => row.rssLink === post?.rssLink,
		)
		const changed =
			post &&
			(!post.read ||
				post.favoriteAt ||
				post.laterAt ||
				post.playback ||
				post.mute ||
				post.readBatch)
		const followedWhenFound =
			subscription &&
			(!subscription.removedAt ||
				!post?.foundAt ||
				Date.parse(post.foundAt) <= Date.parse(subscription.removedAt))
		if (!post || (!changed && !followedWhenFound))
			throw new Refusal(404, 'post-not-found')
		return post
	}

	/** A Post list row, as the API sends it. */
	summary(post: PostRow): PostSummary {
		const source = this.source(post.rssLink)
		return {
			postId: post.postId,
			rssLink: post.rssLink,
			title: post.title,
			link: post.link,
			pubDate: pubDate(post),
			contentSnippet: post.contentSnippet,
			lengthSeconds: post.lengthSeconds,
			read: post.read,
			favoriteAt: post.favoriteAt,
			laterAt: post.laterAt,
			playback: post.playback,
			sourceTitle: source.title,
			kind: source.kind,
			canSubscribe: source.fetched,
			subscribed: this.follows(post.rssLink),
			...(carriesShortPosts(post.rssLink) ? { short: true } : {}),
			muted: this.#mutedView(post),
		}
	}

	#openedView(post: PostRow): OpenedPost {
		return {
			...this.summary(post),
			content: post.content,
			...(post.audioUrl && this.source(post.rssLink).kind === 'podcast'
				? { audioUrl: post.audioUrl }
				: {}),
			...(post.fullArticle ? { fullArticle: true as const } : {}),
		}
	}

	/** The Post with its content, or null when it is not in the reader's feed. */
	opened(postId: string): OpenedPost | null {
		try {
			const post = this.#postOf(postId)
			return this.#openedView(post)
		} catch (error) {
			if (refusalOf(error)) return null
			throw error
		}
	}

	#entry(post: PostRow): PostListEntry {
		const date = (text?: string) => (text ? new Date(text) : undefined)
		return {
			id: post.postId,
			rssLink: post.rssLink,
			title: post.title,
			kind: this.source(post.rssLink).kind,
			publishedAt: date(post.publishedAt),
			discoveredAt: date(post.foundAt),
			read: post.read,
			favoriteAt: date(post.favoriteAt),
			laterAt: date(post.laterAt),
			muted: !!post.mute,
			subscribed: this.follows(post.rssLink),
			lengthSeconds: post.lengthSeconds,
			progress: playbackState(this.source(post.rssLink).kind, post.playback),
		}
	}

	#scope(params: URLSearchParams): PostListScope {
		const list = params.get('list') as PostListScope['list']
		if (list === 'topic') {
			const topicId = params.get('topicId')
			if (!topicId) throw invalidRequest()
			return {
				list,
				topicId,
				rssLinks: this.tree().subscriptionsUnder(topicId),
			}
		}
		if (list !== 'subscription') return { list }
		const rssLink = params.get('rssLink')
		if (!rssLink) throw invalidRequest()
		if (!this.follows(rssLink)) throw notSubscribed()
		return { list, rssLink }
	}

	#list(params: URLSearchParams) {
		return postList({
			userId: this.user.id,
			scope: this.#scope(params),
			order: (params.get('order') ?? undefined) as PostListOrder | undefined,
			filters: {
				kind: (params.get('kind') ?? undefined) as SourceKind | undefined,
				search: params.get('search') ?? undefined,
				unreadOnly: params.get('unread') === '1',
				favoritesOnly: params.get('favorites') === '1',
				showMuted: params.get('muted') === '1',
				rssLink: params.get('source') ?? undefined,
				length: (params.get('length') ??
					undefined) as PostListFilters['length'],
				progress: (params.get('progress') ??
					undefined) as PostListFilters['progress'],
			},
		})
	}

	#listPage(params: URLSearchParams) {
		const list = this.#list(params)
		const cursor = params.get('cursor')
		const after = cursor ? decodeCursor(cursor) : undefined
		const entries = this.#stored().map((post) => ({
			post,
			entry: this.#entry(post),
		}))
		const matching = entries
			.filter(({ entry }) => isInPostList(list, entry))
			.sort((a, b) => comparePostListEntries(list.order)(a.entry, b.entry))
		const rest = matching.filter(
			({ entry }) =>
				!after ||
				comparePostListPositions(
					list.order,
					after,
					positionOf(list.order, entry),
				) < 0,
		)
		const shown = rest.slice(0, this.pageSize)
		const last = shown.at(-1)
		const endCursor = last
			? encodeCursor(positionOf(list.order, last.entry))
			: cursor
		const everything = postList({
			userId: this.user.id,
			scope: list.scope,
			filters: { showMuted: true },
		})
		return {
			ok: true,
			posts: shown.map(({ post }) => this.summary(post)),
			nextCursor: rest.length > shown.length ? endCursor : null,
			endCursor,
			...(cursor
				? {}
				: {
						foundBefore: this.now(),
						count: matching.length,
						listCount: entries.filter(({ entry }) =>
							isInPostList(everything, entry),
						).length,
					}),
		}
	}

	#markListRead(body: Body) {
		const params = new URLSearchParams()
		for (const [key, value] of Object.entries(body as Record<string, unknown>))
			if (typeof value === 'string') params.set(key, value)
		if (body['favorites']) params.set('favorites', '1')
		const marking = markAllAsRead(
			this.#list(params),
			new Date(body['foundBefore'] as string),
		)
		const marked = this.#stored().filter((post) =>
			marking.covers(this.#entry(post)),
		)
		return { ok: true, ...this.#readBatch(marked) }
	}

	/** Reads these Posts at once; the answer's `batchId` undoes it. */
	#readBatch(marked: PostRow[], mute?: MuteReason) {
		const batchId = this.#newId('batch')
		// Only the latest marking that changed something can be undone.
		if (marked.length > 0) for (const post of this.posts) delete post.readBatch
		for (const post of marked)
			Object.assign(post, { read: true, readBatch: batchId, mute })
		this.#announceReadChanges(marked, true)
		return { batchId, count: marked.length }
	}

	#undoMarkRead(batchId: string) {
		const marked = this.posts.filter((post) => post.readBatch === batchId)
		for (const post of marked) {
			post.read = false
			delete post.readBatch
			delete post.mute
		}
		this.#announceReadChanges(marked, false)
		return { ok: true, count: marked.length }
	}

	#announceReadChanges(changed: PostRow[], read: boolean) {
		if (changed.length === 0) return
		const rssLinks = [...new Set(changed.map((post) => post.rssLink))]
		this.#publish('userPosts.readChanged', {
			userId: this.user.id,
			read,
			rssLinks,
			count: changed.length,
		})
		this.#publishUnread(rssLinks)
	}

	#announcePost(post: PostRow, readChanged: boolean) {
		// Reading a Post is how the reader records opening it.
		if (readChanged && post.read) this.#readPostNotification(post.postId)
		this.#publish('userPost.changed', {
			userId: this.user.id,
			postId: post.postId,
			rssLink: post.rssLink,
			read: post.read,
			favoriteAt: post.favoriteAt ?? null,
			laterAt: post.laterAt ?? null,
		})
		if (readChanged) this.#publishUnread([post.rssLink])
	}

	#setRead(postId: string, read?: boolean) {
		const post = this.#postOf(postId)
		post.read = read ?? !post.read
		delete post.readBatch
		if (!post.read) delete post.mute
		this.#announcePost(post, true)
		return { ok: true, postId, read: post.read }
	}

	/** Its page never answers, unless a test gives it an `article`. */
	#askForArticle(postId: string) {
		const post = this.#postOf(postId)
		const { kind } = this.source(post.rssLink)
		const isSummary = kind === 'posts' && post.content.length < 1000
		const article = post.fullArticle ? 'ready' : isSummary ? 'loading' : 'none'
		if (article === 'loading' && post.article) {
			post.content = post.article
			post.fullArticle = true
		}
		return { ok: true, article }
	}

	#toggleCollection(postId: string, collection: 'favorite' | 'later') {
		const post = this.#postOf(postId)
		const key = collection === 'favorite' ? 'favoriteAt' : 'laterAt'
		post[key] = post[key] ? undefined : this.now()
		this.#announcePost(post, false)
		const { favoriteAt, laterAt } = post
		return { ok: true, postId, favoriteAt, laterAt }
	}

	#savePlayback(postId: string, playback: Playback) {
		const post = this.#postOf(postId)
		const { position, duration } = playback
		if (
			!keepsPlayback(this.source(post.rssLink).kind) ||
			!(Number.isInteger(position) && Number.isInteger(duration)) ||
			position < 0 ||
			duration <= 0 ||
			position > duration
		)
			throw invalidRequest()
		const finished = !post.read && finishesPlayback(post.playback, playback)
		post.playback = playback
		if (finished) {
			post.read = true
			this.#announcePost(post, true)
		}
		return { ok: true, postId, read: post.read, finished, playback }
	}

	#reachListEnd(body: Body) {
		const scope = this.#scope(new URLSearchParams(body))
		const rssLinks =
			scope.list === 'subscription'
				? [scope.rssLink]
				: scope.list === 'topic'
					? scope.rssLinks
					: []
		return {
			ok: true,
			loading: rssLinks.filter(
				(rssLink) => this.source(rssLink).olderPosts === 'loading',
			),
		}
	}

	// Mute rules

	/** Unread Posts of active Subscriptions. */
	#unreadPosts() {
		return this.#stored().filter(
			(post) => !post.read && this.follows(post.rssLink),
		)
	}

	#place(rssLink: string): MutePlace {
		const tree = this.tree()
		const holding = tree.topics.filter(({ id }) =>
			tree.subscriptionsUnder(id).includes(rssLink),
		)
		return { rssLink, topicIds: holding.map(({ id }) => id) }
	}

	#muteReason(row: SubscriptionRow, post: PostRow): MuteReason | undefined {
		return muteReasonFor(
			{
				rules: this.muteRules,
				place: this.#place(row.rssLink),
				hideShorts: !!row.hideShorts,
			},
			muteTextOf(post),
			new Date(this.now()),
		)
	}

	#mutedView({ mute }: PostRow): PostSummary['muted'] {
		if (!mute) return undefined
		if (mute.kind === 'short') return { reason: 'short' }
		const { id, phrase } = this.#muteRule(mute.ruleId)
		return { reason: 'rule', ruleId: id, phrase }
	}

	#muteRule(ruleId: string): MuteRule {
		const rule = this.muteRules.find((entry) => entry.id === ruleId)
		if (!rule) throw new Refusal(404, 'mute-rule-not-found')
		return rule
	}

	#listMuteRules() {
		const now = new Date(this.now())
		const nameOf = (scope: MuteScope) =>
			scope.kind === 'topic'
				? this.#topics.find((topic) => topic.id === scope.topicId)?.name
				: scope.kind === 'subscription'
					? this.source(scope.rssLink).title
					: undefined
		return {
			ok: true,
			rules: this.muteRules.toReversed().map((rule) => ({
				id: rule.id,
				phrase: rule.phrase,
				field: rule.field,
				scope: rule.scope,
				scopeName: nameOf(rule.scope),
				expiresAt: rule.expiresAt?.toISOString(),
				expired: !rule.isActive(now),
				mutedCount: this.posts.filter(
					({ mute }) => mute?.kind === 'rule' && mute.ruleId === rule.id,
				).length,
			})),
		}
	}

	/** The scope's Sources; the reader must have it. */
	#checkMuteScope(scope: MuteScope) {
		if (scope.kind === 'subscription' && !this.follows(scope.rssLink))
			throw notSubscribed()
		if (scope.kind === 'topic' && scope.topicId !== null)
			this.tree().subscriptionsUnder(scope.topicId)
	}

	#createMuteRule(body: Body) {
		const rule = MuteRule.create(
			{ ...(body as object), id: this.#newId('rule') } as never,
			new Date(this.now()),
		)
		this.#checkMuteScope(rule.scope)
		if (this.muteRules.length >= MAX_MUTE_RULES)
			throw new Refusal(409, 'too-many-mute-rules')
		this.muteRules.push(rule)
		const matching = this.#unreadPosts().filter(
			(post) =>
				rule.covers(this.#place(post.rssLink)) &&
				rule.matches(muteTextOf(post)),
		)
		const muted = this.#readBatch(matching, { kind: 'rule', ruleId: rule.id })
		return { ok: true, ruleId: rule.id, ...muted }
	}

	#editMuteRule(ruleId: string, body: Body) {
		const rule = this.#muteRule(ruleId)
		if (JSON.stringify(rule.scope) !== JSON.stringify(body['scope']))
			this.#checkMuteScope(body['scope'])
		const edited = rule.edit(body as never, new Date(this.now()))
		this.muteRules = this.muteRules.map((entry) =>
			entry === rule ? edited : entry,
		)
		return { ok: true }
	}

	#deleteMuteRule(ruleId: string) {
		const rule = this.#muteRule(ruleId)
		const unmuted = this.#unmute(
			({ mute }) => mute?.kind === 'rule' && mute.ruleId === ruleId,
		)
		this.muteRules = this.muteRules.filter((entry) => entry !== rule)
		return { ok: true, unmuted }
	}

	#unmute(covers: (post: PostRow) => boolean): number {
		const muted = this.posts.filter((post) => post.mute && covers(post))
		for (const post of muted) delete post.mute
		this.#announceReadChanges(muted, true)
		return muted.length
	}

	#unmutePost(postId: string) {
		const post = this.#postOf(postId)
		this.#unmute((entry) => entry === post)
		return { ok: true }
	}

	#hideShorts(body: Body) {
		const rssLink: string = body['rssLink']
		const row = this.#activeSubscription(rssLink)
		if (!row) throw notSubscribed()
		if (!holdsShorts(rssLink)) throw new Refusal(400, 'shorts-not-supported')
		row.hideShorts = body['hide']
		if (!row.hideShorts) {
			this.#unmute(
				(post) => post.rssLink === rssLink && post.mute?.kind === 'short',
			)
			return { ok: true }
		}
		const shorts = this.#unreadPosts().filter(
			(post) => post.rssLink === rssLink && isShort(post),
		)
		return { ok: true, muted: this.#readBatch(shorts, { kind: 'short' }) }
	}

	// Topics

	/** The Topics and the places of active Subscriptions, in the API's order. */
	tree(): TopicTree {
		return new TopicTree({
			userId: this.user.id,
			topics: this.#topics.toSorted((a, b) => a.position - b.position),
			subscriptions: this.#active()
				.toSorted(
					(a, b) =>
						a.position - b.position ||
						Date.parse(a.subscribedAt) - Date.parse(b.subscribedAt) ||
						(a.rssLink < b.rssLink ? -1 : 1),
				)
				.map(({ rssLink, topicId, position }) => ({
					rssLink,
					topicId,
					position,
				})),
		})
	}

	/** Stores a changed tree over `previous`, as the Topic repository does. */
	saveTree(next: TopicTree, previous = this.tree()) {
		const before = new Map(
			previous.subscriptions.map((place) => [place.rssLink, place]),
		)
		for (const { rssLink, topicId, position } of next.subscriptions) {
			const old = before.get(rssLink)
			if (old?.topicId === topicId && old.position === position) continue
			Object.assign(this.#activeSubscription(rssLink)!, { topicId, position })
		}
		// An ended Subscription whose Topic goes returns to the root.
		const deleted = new Set(previous.deletedIn(next).map((topic) => topic.id))
		for (const row of this.subscriptions)
			if (row.removedAt && row.topicId && deleted.has(row.topicId))
				row.topicId = null
		this.#topics = next.topics.map((topic) => ({ ...topic }))
	}

	/** Replaces the Topics; Subscriptions keep their places. */
	set topics(topics: readonly TopicNode[]) {
		this.#topics = [...topics]
	}

	#treeAnswer(tree = this.tree()) {
		return { ok: true, tree: treeView(tree) }
	}

	#changeTree(change: (tree: TopicTree) => TopicTree) {
		const previous = this.tree()
		const next = change(previous)
		this.saveTree(next, previous)
		return this.#treeAnswer(next)
	}

	#createTopic(body: Body) {
		const id = this.#newId('topic')
		return this.#changeTree((tree) => {
			const created = tree.createTopic({
				id,
				name: body['name'],
				parentId: body['parentId'],
			})
			return body['rssLink']
				? created.moveSubscription(body['rssLink'], { parentId: id })
				: created
		})
	}

	// Notifications

	/** Raised by every change to the Notifications; orders their unread counts. */
	notificationSequence = 0

	#unreadNotifications() {
		return {
			unreadCount: this.notifications.filter((item) => item.readAt === null)
				.length,
			unreadSequence: this.notificationSequence,
		}
	}

	#publishUnreadNotifications() {
		this.#publish('unread.changed', {
			userId: this.user.id,
			kind: 'notifications',
			...this.#unreadNotifications(),
		})
	}

	/** Marks these read; returns how many were unread. */
	#readNotifications(covers: (item: NotificationItem) => boolean): number {
		const unread = this.notifications.filter(
			(item) => item.readAt === null && covers(item),
		)
		const readAt = this.now()
		for (const item of unread) item.readAt = readAt
		if (unread.length > 0) {
			this.notificationSequence += 1
			this.#publishUnreadNotifications()
		}
		return unread.length
	}

	#readPostNotification(postId: string): number {
		return this.#readNotifications(
			(item) => item.type === 'new_post' && item.post.postId === postId,
		)
	}

	#listNotifications(query: URLSearchParams) {
		const cursor = query.get('cursor')
		const position = (item: NotificationItem): PostListPosition => ({
			at: new Date(item.createdAt),
			id: item.notificationId,
		})
		const compare = (a: PostListPosition, b: PostListPosition) =>
			comparePostListPositions('newest', a, b)
		const after = cursor ? decodeCursor(cursor) : undefined
		const rest = this.notifications
			.toSorted((a, b) => compare(position(a), position(b)))
			.filter((item) => !after || compare(after, position(item)) < 0)
		const shown = rest.slice(0, Number(query.get('limit') ?? 20))
		return {
			ok: true,
			notifications: shown,
			nextCursor:
				rest.length > shown.length
					? encodeCursor(position(shown.at(-1)!))
					: null,
			...(cursor ? {} : this.#unreadNotifications()),
		}
	}

	#readNotification(notificationId: string) {
		const item = this.notifications.find(
			(entry) => entry.notificationId === notificationId,
		)
		if (!item) throw new Refusal(404, 'notification-not-found')
		this.#readNotifications((entry) => entry === item)
		return {
			ok: true,
			notificationId,
			readAt: item.readAt,
			...this.#unreadNotifications(),
		}
	}

	// Settings

	#settingsAnswer() {
		return { ok: true, settings: structuredClone(this.settings) }
	}

	#setTimezone(timezone: string) {
		try {
			new Intl.DateTimeFormat('en-US', { timeZone: timezone })
		} catch {
			throw new Refusal(400, 'invalid-timezone')
		}
		this.settings.timezone = timezone
		return this.#settingsAnswer()
	}

	#notifyView(row: SubscriptionRow) {
		const { title, kind } = this.source(row.rssLink)
		return {
			rssLink: row.rssLink,
			feedTitle: title,
			kind,
			notify: row.notify,
			email: row.notifyEmail,
			push: row.notifyPush,
		}
	}

	#listNotify() {
		const label = (row: SubscriptionRow) =>
			this.source(row.rssLink).title ?? row.rssLink
		return {
			ok: true,
			subscriptions: this.#active()
				.sort(
					(a, b) =>
						Number(b.notify) - Number(a.notify) ||
						label(a).localeCompare(label(b), undefined, {
							sensitivity: 'base',
						}) ||
						a.rssLink.localeCompare(b.rssLink),
				)
				.map((row) => this.#notifyView(row)),
		}
	}

	#changeNotify(body: Body) {
		const row = this.#activeSubscription(body['rssLink'])
		if (!row) throw notSubscribed()
		const next = applyNotifyChange(
			{ notify: row.notify, email: row.notifyEmail, push: row.notifyPush },
			{ notify: body['notify'], email: body['email'], push: body['push'] },
			{
				email: this.settings.channels.email,
				push: this.settings.channels.push ?? false,
			},
		)
		Object.assign(row, {
			notify: next.notify,
			notifyEmail: next.email,
			notifyPush: next.push,
		})
		return { ok: true, subscription: this.#notifyView(row) }
	}

	#listPushDevices() {
		return {
			ok: true,
			publicKey: this.settings.channels.push === null ? null : PUSH_KEY,
			devices: this.pushDevices.toSorted((a, b) =>
				a.createdAt < b.createdAt ? 1 : -1,
			),
		}
	}

	#registerPushDevice(endpoint: string) {
		if (this.settings.channels.push === null)
			throw new Refusal(404, 'not-found')
		if (!endpoint.startsWith('https://'))
			throw new Refusal(400, 'invalid-push-device')
		const known = this.pushDevices.find((row) => row.endpoint === endpoint)
		const device = {
			deviceId: known?.deviceId ?? this.#newId('device'),
			endpoint,
			...this.deviceNames,
			createdAt: this.now(),
		}
		this.#dropPushDevice((row) => row === known)
		this.pushDevices.push(device)
		return { ok: true, device }
	}

	#dropPushDevice(gone: (device: PushDeviceView) => boolean) {
		this.pushDevices = this.pushDevices.filter((device) => !gone(device))
		return { ok: true }
	}

	#disableAllNotify() {
		const disabled = this.#active().filter((row) => row.notify).length
		// Ended ones too, so subscribing again does not bring Notify back.
		for (const row of this.subscriptions) row.notify = false
		return { ok: true, disabled }
	}

	#shortcutsAnswer(custom: CustomShortcuts) {
		this.shortcuts.custom = custom
		return { ok: true, shortcuts: { custom: { ...custom } } }
	}

	#changeShortcut(action: string, binding: string) {
		const result = applyShortcutChange(this.shortcuts.custom, action, binding)
		if (result.ok) return this.#shortcutsAnswer(result.custom)
		if (result.reason === 'conflict')
			throw new Refusal(409, 'shortcut-conflict', {
				conflictWith: result.conflictWith,
			})
		throw new Refusal(
			400,
			result.reason === 'reserved' ? 'shortcut-reserved' : 'invalid-shortcut',
		)
	}

	#resetShortcut(action: string) {
		if (!isShortcutActionId(action)) throw new Refusal(400, 'invalid-shortcut')
		return this.#shortcutsAnswer(resetShortcut(this.shortcuts.custom, action))
	}

	// The account

	#deleteAccount(confirmation: string) {
		if (confirmation.trim().toLowerCase() !== this.user.email)
			throw new Refusal(400, 'not-confirmed')
		this.signedIn = false
		return { ok: true }
	}

	#signOut() {
		this.signedIn = false
		return { ok: true }
	}

	#export(name: string, extension: string, type: string, body: string) {
		const day = this.now().slice(0, 10)
		return new File({
			status: 200,
			headers: {
				'content-type': `${type}; charset=utf-8`,
				'content-disposition': `attachment; filename="media-crawler-${name}-${day}.${extension}"`,
			},
			body,
		})
	}

	/** Every route the stand-in answers. The rest a spec answers itself. */
	readonly #routes: Record<string, Handler> = {
		'GET /auth/me': () => ({
			...this.user,
			searchEnabled: this.searchEnabled,
			searchText: this.settings.search.text,
		}),
		'POST /auth/sign-in/request': () => ({ ok: true }),
		'POST /auth/sign-out': ({ body }) => {
			this.#dropPushDevice(({ endpoint }) => endpoint === body['pushEndpoint'])
			return this.#signOut()
		},
		'GET /account/export': () =>
			this.#export(
				'export',
				'json',
				'application/json',
				JSON.stringify({ formatVersion: 4, sections: {} }),
			),
		'GET /account/export/subscriptions': () =>
			this.#export(
				'subscriptions',
				'opml',
				'text/x-opml',
				'<?xml version="1.0" encoding="UTF-8"?><opml version="2.0"/>',
			),
		'DELETE /account': ({ body }) => this.#deleteAccount(body['confirmation']),

		'GET /feed': () => ({ ok: true, feeds: this.feeds() }),
		'POST /feed': ({ body }) => this.#subscribe(body['rawRssLink']),
		'DELETE /feed': ({ query }) =>
			this.#unsubscribe(query.get('rawRssLink') ?? ''),
		'POST /feed/preview': ({ body }) => this.#preview(body['rawRssLink']),
		'POST /feed/refresh': ({ body }) => this.#refresh(body['rawRssLink']),
		'GET /feed/unread-total': () => ({
			ok: true,
			unreadTotal: this.unreadTotal(),
		}),
		'GET /feed/post': ({ query }) => {
			const post = this.#postOf(query.get('postId') ?? '')
			return {
				ok: true,
				post: this.#openedView(post),
			}
		},
		'POST /feed/post/article': ({ body }) =>
			this.#askForArticle(body['postId']),
		'GET /feed/posts': ({ query }) => this.#listPage(query),
		'POST /feed/posts/end': ({ body }) => this.#reachListEnd(body),
		'POST /feed/posts/read': ({ body }) => this.#markListRead(body),
		'POST /feed/posts/unread': ({ body }) =>
			this.#undoMarkRead(body['batchId']),
		'POST /feed/posts/unread-among': ({ body }) => ({
			ok: true,
			unread: (body['postIds'] as string[]).filter((postId) =>
				this.posts.some((post) => post.postId === postId && !post.read),
			),
		}),
		'POST /feed/items/read': ({ body }) =>
			this.#setRead(body['postId'], body['read']),
		'POST /feed/items/collection': ({ body }) =>
			this.#toggleCollection(body['postId'], body['collection']),
		'POST /feed/items/playback': ({ body }) =>
			this.#savePlayback(body['postId'], {
				position: body['position'],
				duration: body['duration'],
			}),

		'POST /search/posts': ({ body }) =>
			this.#search(body as unknown as SearchRequest),

		'GET /topics': () => this.#treeAnswer(),
		'POST /topics': ({ body }) => this.#createTopic(body),
		'PUT /topics': ({ body }) =>
			this.#changeTree((tree) => {
				if (body['revision'] !== treeView(tree).revision)
					throw new StaleTopicStructure()
				return tree.restructure(body as never, () => this.#newId('topic'))
			}),
		'POST /topics/subscriptions/move': ({ body }) =>
			this.#changeTree((tree) =>
				tree.moveSubscription(body['rssLink'], body as never),
			),
		'POST /topics/:id/move': ({ params: [id], body }) =>
			this.#changeTree((tree) => tree.moveTopic(id!, body as never)),
		'PATCH /topics/:id': ({ params: [id], body }) =>
			this.#changeTree((tree) => tree.renameTopic(id!, body['name'])),
		'DELETE /topics/:id': ({ params: [id] }) =>
			this.#changeTree((tree) => tree.deleteTopic(id!)),

		'GET /mute-rules': () => this.#listMuteRules(),
		'POST /mute-rules': ({ body }) => this.#createMuteRule(body),
		'PUT /mute-rules/:id': ({ params: [id], body }) =>
			this.#editMuteRule(id!, body),
		'DELETE /mute-rules/:id': ({ params: [id] }) => this.#deleteMuteRule(id!),
		'POST /mute-rules/unmute': ({ body }) => this.#unmutePost(body['postId']),
		'POST /mute-rules/hide-shorts': ({ body }) => this.#hideShorts(body),

		'GET /notifications': ({ query }) => this.#listNotifications(query),
		'GET /notifications/unread-count': () => ({
			ok: true,
			...this.#unreadNotifications(),
		}),
		'POST /notifications/read-by-post': ({ body }) => ({
			ok: true,
			marked: this.#readPostNotification(body['postId']),
			...this.#unreadNotifications(),
		}),
		'POST /notifications/read-all': () => ({
			ok: true,
			marked: this.#readNotifications(() => true),
			...this.#unreadNotifications(),
		}),
		'POST /notifications/:id/read': ({ params: [id] }) =>
			this.#readNotification(id!),

		'GET /push/devices': () => this.#listPushDevices(),
		'PUT /push/devices': ({ body }) =>
			this.#registerPushDevice(body['endpoint']),
		'DELETE /push/devices/:id': ({ params: [id] }) =>
			this.#dropPushDevice(({ deviceId }) => deviceId === id),

		'GET /settings': () => this.#settingsAnswer(),
		'PUT /settings/timezone': ({ body }) => this.#setTimezone(body['timezone']),
		'PUT /settings/channels': ({ body }) => {
			Object.assign(this.settings.channels, body)
			return this.#settingsAnswer()
		},
		'PATCH /settings/digest': ({ body }) => {
			Object.assign(this.settings.digest, body)
			return this.#settingsAnswer()
		},
		'PUT /settings/search': ({ body }) => {
			this.settings.search = { text: body['text'] }
			return this.#settingsAnswer()
		},
		'GET /settings/subscriptions': () => this.#listNotify(),
		'PATCH /settings/subscriptions/notify': ({ body }) =>
			this.#changeNotify(body),
		'POST /settings/subscriptions/notify/disable-all': () =>
			this.#disableAllNotify(),
		'GET /settings/shortcuts': () =>
			this.#shortcutsAnswer(this.shortcuts.custom),
		'PUT /settings/shortcuts/:action': ({ params: [action], body }) =>
			this.#changeShortcut(action!, body['binding']),
		'DELETE /settings/shortcuts/:action': ({ params: [action] }) =>
			this.#resetShortcut(action!),
		'DELETE /settings/shortcuts': () => this.#shortcutsAnswer({}),
	}

	/** The route's handler and its path parameters; a literal path wins. */
	#route(method: string, path: string): [Handler, string[]] {
		const exact = this.#routes[`${method} ${path}`]
		if (exact) return [exact, []]
		const segments = path.split('/')
		for (const [route, handler] of Object.entries(this.#routes)) {
			const [routeMethod, pattern] = route.split(' ') as [string, string]
			const parts = pattern.split('/')
			if (routeMethod !== method || parts.length !== segments.length) continue
			const params: string[] = []
			const fits = parts.every((part, index) => {
				if (!part.startsWith(':')) return part === segments[index]
				params.push(decodeURIComponent(segments[index]!))
				return true
			})
			if (fits) return [handler, params]
		}
		throw new Error(`The stand-in server has no ${method} ${path}`)
	}
}

/** An answer that is a file, not JSON. */
class File {
	readonly answer: StandInAnswer
	constructor(answer: StandInAnswer) {
		this.answer = answer
	}
}

const holdsShorts = (rssLink: string) => isYoutubeLink(new URL(rssLink))

/** YouTube's feeds link a Short under `/shorts/`; the stand-in asks nobody else. */
const isShort = (post: PostRow) =>
	/^https:\/\/www\.youtube\.com\/shorts\//.test(post.link)

const muteTextOf = (post: PostRow): MuteText => ({
	title: normalized(post.title),
	text: normalized(post.content.replace(/<[^>]*>/g, ' ')),
	isShort: isShort(post),
})

function pubDate(post: PostRow): string {
	return post.publishedAt ? new Date(post.publishedAt).toISOString() : ''
}

function treeView(tree: TopicTree) {
	const topics = tree.topics.map(({ id, parentId, name, position }) => ({
		id,
		parentId,
		name,
		position,
	}))
	const subscriptions = tree.subscriptions.map(
		({ rssLink, topicId, position }) => ({ rssLink, topicId, position }),
	)
	return {
		// Names the content, so changing it back gives the same revision again.
		revision: createHash('sha256')
			.update(
				JSON.stringify(
					[topics, subscriptions].map((rows) =>
						rows.map((row) => JSON.stringify(row)).sort(),
					),
				),
			)
			.digest('hex'),
		topics,
		subscriptions,
	}
}

function encodeCursor({ at, id }: PostListPosition): string {
	return Buffer.from(JSON.stringify([at?.toISOString() ?? null, id])).toString(
		'base64url',
	)
}

function decodeCursor(cursor: string): PostListPosition {
	try {
		const value: unknown = JSON.parse(
			Buffer.from(cursor, 'base64url').toString('utf8'),
		)
		if (Array.isArray(value) && value.length === 2) {
			const [at, id] = value
			if (typeof id === 'string' && at === null) return { at, id }
			if (typeof id === 'string' && Date.parse(at))
				return { at: new Date(at), id }
		}
	} catch {
		// Not a cursor.
	}
	throw new Refusal(400, 'invalid-cursor')
}

/** A stand-in server holding `world`. */
export function serverOf(
	world: World,
	user: { id: string; email: string },
	clock?: () => number,
): StandInServer {
	const server = new StandInServer(user, clock)
	server.sources = world.sources.map((source) => ({
		rssLink: source.rssLink,
		title: source.title,
		kind: source.kind,
		fetched: !source.unfetched,
		lastFetchAt: source.unfetched
			? undefined
			: (source.lastFetchAt ?? server.now()),
		refresh: source.manualAt === undefined ? {} : { manualAt: source.manualAt },
		olderPosts: source.olderPosts,
	}))
	server.posts = (world.posts ?? []).map(({ unread, waiting, ...post }) => ({
		title: post.postId,
		link: `https://posts.example/${post.postId}`,
		contentSnippet: '',
		content: '',
		...post,
		read: !unread,
		waiting: waiting ?? false,
	}))
	server.topics = world.topics ?? []
	for (const [position, row] of (world.subscriptions ?? []).entries())
		server.follow({
			rssLink: row.rssLink,
			subscribedAt: row.subscribedAt ?? server.now(),
			notify: row.notify ?? false,
			notifyEmail: row.email ?? false,
			topicId: row.topicId ?? null,
			position,
		})
	// The API numbers the places in each level from 0.
	for (const place of server.tree().subscriptions)
		Object.assign(
			server.subscriptions.find((row) => row.rssLink === place.rssLink)!,
			{ position: place.position },
		)
	server.notifications = (world.notifications ?? []).map((given) => {
		const { title, kind } = server.source(given.rssLink)
		const base = {
			notificationId: given.notificationId,
			createdAt: given.createdAt,
			readAt: given.readAt ?? null,
			source: { rssLink: given.rssLink, feedTitle: title, kind },
		}
		if ('postIds' in given)
			return {
				...base,
				type: 'new_posts_burst',
				postCount: given.postIds.length,
			}
		const post = server.posts.find((entry) => entry.postId === given.postId)!
		return {
			...base,
			type: 'new_post',
			post: { postId: post.postId, title: post.title, link: post.link },
		}
	})
	if (server.notifications.length > 0) server.notificationSequence = 1
	server.settings.channels.email = !world.emailOff
	return server
}

/** The stand-in behind the scenarios' interface (`webBehaviour.test.ts`). */
export function standInFor(world: World): ApiUnderTest {
	const server = serverOf(world, READER)
	return {
		async send({ method, path, query, body }) {
			const { status, json } = server.answer({
				method,
				path,
				query: new URLSearchParams(query),
				body,
			})
			return { status, body: JSON.parse(JSON.stringify(json)) }
		},
		events: () => server.published,
	}
}

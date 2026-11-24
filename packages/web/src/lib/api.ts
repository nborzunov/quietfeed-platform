import {
	failureKind,
	failureMessage,
	type ApiFailure,
	type FailureKind,
} from '#lib/api-failure.ts'
/**
 * Every API request goes under `/api`. Page paths such as `/settings` and
 * `/unsubscribe` are also API routes, so the prefix keeps them apart; the dev and
 * preview proxy (vite.config.ts) and Caddy strip it before the API sees the path.
 */
export const API_PREFIX = '/api'

/** The browser URL of an API route path (as written in the API contracts). */
export function apiUrl(path: string): string {
	return `${API_PREFIX}${path}`
}

export type { FailureKind } from '#lib/api-failure.ts'

/**
 * A failed API request. `message` is catalog copy for the reader (see
 * `failureMessage`), never the server's own text.
 */
export class ApiError extends Error implements ApiFailure {
	readonly status: number
	readonly code: string
	readonly retryAfterSeconds?: number
	readonly kind: FailureKind

	constructor(status: number, code = '', retryAfterSeconds?: number) {
		const failure = { status, code, retryAfterSeconds }
		super(failureMessage(failure))
		this.name = 'ApiError'
		this.status = status
		this.code = code
		this.retryAfterSeconds = retryAfterSeconds
		this.kind = failureKind(failure)
	}
}

/** The session ended (a 401 `signed-out`); the app shell returns to Sign in. */
const sessionExpiredListeners = new Set<() => void>()

export function onSessionExpired(listener: () => void): () => void {
	sessionExpiredListeners.add(listener)
	return () => sessionExpiredListeners.delete(listener)
}

/** A request that never got an answer: offline, or the API or its proxy is down. */
function noResponse(): ApiError {
	const offline = typeof navigator !== 'undefined' && navigator.onLine === false
	return new ApiError(0, offline ? 'offline' : 'unreachable')
}

function retryAfterSeconds(
	response: Response,
	body: FailureBody | null,
): number | undefined {
	const header = response.headers.get('retry-after')
	if (header && /^\d+$/.test(header)) return Number(header)
	const at = header ? Date.parse(header) : Date.parse(body?.retryAt ?? '')
	if (Number.isNaN(at)) return undefined
	return Math.max(0, Math.round((at - Date.now()) / 1000))
}

/** Maps a failed response to an ApiError and announces an ended session. */
function failure(response: Response, body: FailureBody | null): ApiError {
	const code =
		typeof body?.error === 'string'
			? body.error
			: // A 5xx without the API's failure body came from a proxy: the API is not answering.
				response.status >= 500
				? 'unreachable'
				: ''
	const error = new ApiError(
		response.status,
		code,
		retryAfterSeconds(response, body),
	)
	if (error.kind === 'signed-out') {
		forgetAccount()
		for (const listener of [...sessionExpiredListeners]) listener()
	}
	return error
}

export type Account = {
	id: string
	email: string
}

export type SourceKind = 'video' | 'podcast' | 'posts'

export type TimelineFeed = {
	refresh?: {
		retryAt?: number
		error?: string
		dueAt?: number
		manualAt?: number
	}
	latestPostAt?: string
	subscribedAt?: string
	rssLink: string
	feedTitle?: string
	kind?: SourceKind
	imageUrl?: string
	lastFetchAt?: string
	postCount: number
	unreadCount: number
	/** Notify (bell) is on for this Subscription. */
	notify: boolean
	/** Saved Email choice for Notify, even while the global Email channel masks it. */
	notifyEmail: boolean
}

export type PreviewPost = {
	postId: string
	title: string
	link: string
	pubDate: string
	contentSnippet: string
	imageUrl?: string
}

export type PreviewFeed = {
	rssLink: string
	feedTitle?: string
	kind?: SourceKind
	lastFetchAt?: string
	posts: PreviewPost[]
}

export type FeedItem = {
	canSubscribe?: boolean
	sourceUnavailable?: string
	favoriteAt?: string
	laterAt?: string
	subscribed?: boolean
	sourceTitle?: string
	kind?: SourceKind
	postId: string
	rssLink: string
	title?: string
	link: string
	pubDate: string
	content: string
	contentSnippet: string
	imageUrl?: string
	read: boolean
}

/** The API's `failure` body; `retryAt` comes with the Source preview limit. */
type FailureBody = {
	error?: unknown
	retryAt?: string
}

/** Reader-facing copy for any thrown value. */
export function errorMessage(error: unknown): string {
	if (error instanceof ApiError) return error.message
	return failureMessage({ status: 500, code: '' })
}

/** Why the account could not be read; the app shell shows it and retries. */
export type Connection = 'offline' | 'unreachable' | 'unavailable'

/**
 * The signed-in account, or why it could not be read. Only a 401 means signed
 * out. `connection` is set when the API did not answer usefully: `offline` and
 * `unreachable` when no answer (or a proxy page) came back, `unavailable` when
 * the API itself failed (5xx). A failure is retried once after `retryDelayMs`,
 * so a brief stall (e.g. a database pool timeout) never reaches the reader.
 */
export async function readAccount(
	fetchImpl: typeof fetch = fetch,
	{ retryDelayMs = 400 }: { retryDelayMs?: number } = {},
): Promise<{
	account: Account | null
	connection: Connection | null
}> {
	const attempt = async (): Promise<{
		account: Account | null
		connection: Connection | null
	}> => {
		const down = (connection: Connection) => ({ account: null, connection })
		let response: Response
		try {
			response = await fetchImpl(apiUrl('/auth/me'), {
				credentials: 'include',
			})
		} catch {
			return down(noResponse().code === 'offline' ? 'offline' : 'unreachable')
		}
		if (response.status === 401) return { account: null, connection: null }
		if (!response.ok) {
			const body = (await response
				.json()
				.catch(() => null)) as FailureBody | null
			// The API answered with its failure body: it is up but failing for now.
			return down(
				typeof body?.error === 'string' ? 'unavailable' : 'unreachable',
			)
		}
		const account = (await response.json().catch(() => null)) as Account | null
		if (!account) return down('unreachable')
		return { account, connection: null }
	}
	const first = await attempt()
	if (first.connection === null || first.connection === 'offline') return first
	await new Promise((resolve) => setTimeout(resolve, retryDelayMs))
	return attempt()
}

/** The last account the API confirmed; only a 401 or signing out clears it. */
let knownAccount: Account | null = null

/**
 * The account for the app shell. A failure to read it (offline, unreachable or
 * a 5xx) keeps the account the API last confirmed, so a transient fault never
 * drops a signed-in reader into the signed-out view. A 5xx then shows no
 * banner: the reader's own loads show Try again if they fail too.
 */
export async function loadAccount(
	fetchImpl: typeof fetch = fetch,
	options?: { retryDelayMs?: number },
): Promise<{ account: Account | null; connection: Connection | null }> {
	const result = await readAccount(fetchImpl, options)
	if (result.connection === null) {
		knownAccount = result.account
		return result
	}
	if (!knownAccount) return result
	return {
		account: knownAccount,
		connection: result.connection === 'unavailable' ? null : result.connection,
	}
}

/** Signed out or deleted on purpose: the next account read starts fresh. */
export function forgetAccount() {
	knownAccount = null
}

export function requestSignInCode(
	email: string,
	fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true }> {
	return request(
		'/auth/sign-in/request',
		{
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ email }),
		},
		fetchImpl,
	)
}

export function verifySignInCode(
	email: string,
	code: string,
	fetchImpl: typeof fetch = fetch,
): Promise<Account> {
	return request(
		'/auth/sign-in/verify',
		{
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ email, code }),
		},
		fetchImpl,
	)
}

export function signOut(
	fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true }> {
	return request<{ ok: true }>(
		'/auth/sign-out',
		{ method: 'POST' },
		fetchImpl,
	).then((result) => {
		forgetAccount()
		return result
	})
}

export function previewFeed(
	userId: string,
	rawRssLink: string,
	fetchImpl: typeof fetch = fetch,
): Promise<PreviewFeed> {
	return request(
		'/feed/preview',
		{
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ userId, rawRssLink }),
		},
		fetchImpl,
	)
}

export function subscribeToSource(
	userId: string,
	rawRssLink: string,
	fetchImpl: typeof fetch = fetch,
): Promise<{ rssLink: string }> {
	return request(
		'/feed',
		{
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ userId, rawRssLink }),
		},
		fetchImpl,
	)
}

export function unsubscribeFromSource(
	userId: string,
	rawRssLink: string,
	fetchImpl: typeof fetch = fetch,
): Promise<{ rssLink: string }> {
	const query = new URLSearchParams({ userId, rawRssLink })
	return request(`/feed?${query}`, { method: 'DELETE' }, fetchImpl)
}

export async function getTimeline(
	userId: string,
	fetchImpl: typeof fetch = fetch,
): Promise<TimelineFeed[]> {
	const query = new URLSearchParams({ userId })
	const body = await request<{ feeds: TimelineFeed[] }>(
		`/feed?${query}`,
		undefined,
		fetchImpl,
	)
	return body.feeds
}

export async function getFeedItems(
	userId: string,
	rawRssLink: string,
	fetchImpl: typeof fetch = fetch,
): Promise<FeedItem[]> {
	const query = new URLSearchParams({ userId, rawRssLink })
	const body = await request<{ userPosts: FeedItem[] }>(
		`/feed/items?${query}`,
		undefined,
		fetchImpl,
	)
	return body.userPosts
}

export function toggleRead(
	userId: string,
	postId: string,
	fetchImpl: typeof fetch = fetch,
): Promise<{ postId: string; read: boolean }> {
	return request(
		'/feed/items/read',
		{
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ userId, postId }),
		},
		fetchImpl,
	)
}

export type AccountExportKind = 'subscriptions' | 'all'

const exportPaths: Record<AccountExportKind, string> = {
	subscriptions: '/account/export/subscriptions',
	all: '/account/export',
}

/** Downloads an account export with the server-chosen dated file name. */
export async function downloadAccountExport(
	kind: AccountExportKind,
	fetchImpl: typeof fetch = fetch,
): Promise<{ blob: Blob; filename: string }> {
	let response: Response
	try {
		response = await fetchImpl(apiUrl(exportPaths[kind]), {
			credentials: 'include',
		})
	} catch {
		throw noResponse()
	}
	if (!response.ok) {
		const body = (await response.json().catch(() => null)) as FailureBody | null
		throw failure(response, body)
	}
	const disposition = response.headers.get('content-disposition') ?? ''
	const filename =
		/filename="([^"]+)"/.exec(disposition)?.[1] ?? 'media-crawler-export'
	return { blob: await response.blob(), filename }
}

export function deleteAccount(
	confirmation: string,
	fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true }> {
	return request<{ ok: true }>(
		'/account',
		{
			method: 'DELETE',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ confirmation }),
		},
		fetchImpl,
	).then((result) => {
		forgetAccount()
		return result
	})
}

async function request<T>(
	path: string,
	init: RequestInit | undefined,
	fetchImpl: typeof fetch,
): Promise<T> {
	let response: Response
	try {
		response = await fetchImpl(apiUrl(path), {
			...init,
			credentials: 'include',
		})
	} catch {
		throw noResponse()
	}

	const body = (await response.json().catch(() => null)) as T | null
	if (response.ok && body) return body
	// A 2xx without JSON did not come from the API (a captive portal, a proxy page).
	if (response.ok) throw new ApiError(502, 'unreachable')
	throw failure(response, body as FailureBody | null)
}

export async function getCollection(
	userId: string,
	collection: 'favorite' | 'later',
	fetchImpl: typeof fetch = fetch,
): Promise<FeedItem[]> {
	const query = new URLSearchParams({ userId, collection })
	const body = await request<{ userPosts: FeedItem[] }>(
		`/feed/collection?${query}`,
		undefined,
		fetchImpl,
	)
	return body.userPosts
}
export function toggleCollection(
	userId: string,
	postId: string,
	collection: 'favorite' | 'later',
) {
	return request(
		'/feed/items/collection',
		{
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ userId, postId, collection }),
		},
		fetch,
	)
}

export function refreshFeed(userId: string, rawRssLink: string) {
	return request(
		'/feed/refresh',
		{
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ userId, rawRssLink }),
		},
		fetch,
	)
}

/*
 * Digests, notifications and their settings. These types mirror the API contracts in
 * packages/api/src/api/contracts/; `api-contracts.check.ts` fails type-checking when
 * they drift. These endpoints use the session cookie only (no userId parameter).
 */

export type DigestFrequency = 'daily' | 'weekly'

export type DigestSettings = {
	enabled: boolean
	frequency: DigestFrequency
	/** ISO weekday (1 = Monday … 7 = Sunday) for weekly Digests; defaults to Friday (5). */
	weekday: number
	/** `HH:MM`, 24-hour, in the user's time zone; defaults to `12:00`. */
	time: string
	/** Saved Digest Email choice; applies only while `channels.email` is on. */
	email: boolean
}

export type NotificationSettings = {
	/** IANA time zone; null until detected or chosen. */
	timezone: string | null
	/** Global channels; in-app is always on. */
	channels: { email: boolean }
	digest: DigestSettings
}

export type SubscriptionNotify = {
	rssLink: string
	feedTitle?: string
	kind?: SourceKind
	imageUrl?: string
	notify: boolean
	/** Saved Email choice, even while masked by the global Email channel. */
	email: boolean
}

export type SourceRef = {
	rssLink: string
	feedTitle?: string
	kind?: SourceKind
	imageUrl?: string
}

export type NotificationType = 'digest' | 'new_post' | 'new_posts_burst'

type NotificationBase = {
	notificationId: string
	createdAt: string
	/** Null while unread. */
	readAt: string | null
}

export type NewPostNotification = NotificationBase & {
	type: 'new_post'
	post: { postId: string; title?: string; link: string; imageUrl?: string }
	source: SourceRef
}

export type NewPostsBurstNotification = NotificationBase & {
	type: 'new_posts_burst'
	source: SourceRef
	postCount: number
}

export type DigestNotification = NotificationBase & {
	type: 'digest'
	digest: {
		digestId: string
		frequency: DigestFrequency
		periodStart: string
		periodEnd: string
		postCount: number
		/** First titles (at most 3); "+N more" is `postCount - titles.length`. */
		titles: string[]
	}
}

export type NotificationItem =
	NewPostNotification | NewPostsBurstNotification | DigestNotification

export type PageQuery = { cursor?: string; limit?: number }

export type NotificationPage = {
	notifications: NotificationItem[]
	/** Included on the first page. */
	unreadCount?: number
	/** Null on the last page. */
	nextCursor: string | null
}

export type DigestSummary = {
	digestId: string
	frequency: DigestFrequency
	periodStart: string
	periodEnd: string
	createdAt: string
	postCount: number
}

export type DigestPage = {
	digests: DigestSummary[]
	nextCursor: string | null
}

/** Same shape as `getFeedItems` entries so existing Post rows render it. */
export type DigestPost = {
	postId: string
	rssLink: string
	title?: string
	link: string
	pubDate: string
	content: string
	contentSnippet: string
	imageUrl?: string
	read: boolean
	favoriteAt?: string
	laterAt?: string
}

export type DigestSourceGroup = {
	source: SourceRef
	posts: DigestPost[]
}

export type DigestDetail = {
	digest: DigestSummary
	unreadCount: number
	groups: DigestSourceGroup[]
}

export type UnsubscribePurpose = 'source_email' | 'digest_email'

export type UnsubscribeResult = {
	purpose: UnsubscribePurpose
	rssLink?: string
	feedTitle?: string
}

function jsonInit(method: string, body?: unknown): RequestInit {
	if (body === undefined) return { method }
	return {
		method,
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body),
	}
}

function pageSearch(page: PageQuery): string {
	const query = new URLSearchParams()
	if (page.cursor) query.set('cursor', page.cursor)
	if (page.limit !== undefined) query.set('limit', String(page.limit))
	const text = query.toString()
	return text ? `?${text}` : ''
}

export async function getNotificationSettings(
	fetchImpl: typeof fetch = fetch,
): Promise<NotificationSettings> {
	const body = await request<{ settings: NotificationSettings }>(
		'/settings',
		undefined,
		fetchImpl,
	)
	return body.settings
}

export async function updateTimezone(
	timezone: string,
	fetchImpl: typeof fetch = fetch,
): Promise<NotificationSettings> {
	const body = await request<{ settings: NotificationSettings }>(
		'/settings/timezone',
		jsonInit('PUT', { timezone }),
		fetchImpl,
	)
	return body.settings
}

export async function updateChannels(
	channels: { email: boolean },
	fetchImpl: typeof fetch = fetch,
): Promise<NotificationSettings> {
	const body = await request<{ settings: NotificationSettings }>(
		'/settings/channels',
		jsonInit('PUT', channels),
		fetchImpl,
	)
	return body.settings
}

export async function updateDigestSettings(
	change: Partial<DigestSettings>,
	fetchImpl: typeof fetch = fetch,
): Promise<NotificationSettings> {
	const body = await request<{ settings: NotificationSettings }>(
		'/settings/digest',
		jsonInit('PATCH', change),
		fetchImpl,
	)
	return body.settings
}

export async function listSubscriptionNotify(
	fetchImpl: typeof fetch = fetch,
): Promise<SubscriptionNotify[]> {
	const body = await request<{ subscriptions: SubscriptionNotify[] }>(
		'/settings/subscriptions',
		undefined,
		fetchImpl,
	)
	return body.subscriptions
}

/** Turning Notify on without `email` preselects the global Email channel. */
export async function updateSubscriptionNotify(
	change: { rssLink: string; notify?: boolean; email?: boolean },
	fetchImpl: typeof fetch = fetch,
): Promise<SubscriptionNotify> {
	const body = await request<{ subscription: SubscriptionNotify }>(
		'/settings/subscriptions/notify',
		jsonInit('PATCH', change),
		fetchImpl,
	)
	return body.subscription
}

export async function disableAllNotify(
	fetchImpl: typeof fetch = fetch,
): Promise<{ disabled: number }> {
	return request(
		'/settings/subscriptions/notify/disable-all',
		jsonInit('POST'),
		fetchImpl,
	)
}

export function listNotifications(
	page: PageQuery = {},
	fetchImpl: typeof fetch = fetch,
): Promise<NotificationPage> {
	return request(`/notifications${pageSearch(page)}`, undefined, fetchImpl)
}

export async function getUnreadNotificationCount(
	fetchImpl: typeof fetch = fetch,
): Promise<number> {
	const body = await request<{ unreadCount: number }>(
		'/notifications/unread-count',
		undefined,
		fetchImpl,
	)
	return body.unreadCount
}

export function markNotificationRead(
	notificationId: string,
	fetchImpl: typeof fetch = fetch,
): Promise<{ notificationId: string; readAt: string; unreadCount: number }> {
	return request(
		`/notifications/${encodeURIComponent(notificationId)}/read`,
		jsonInit('POST'),
		fetchImpl,
	)
}

/** The reader opened a Post: the server reads its single-Post Notification. */
export function markPostNotificationRead(
	postId: string,
	fetchImpl: typeof fetch = fetch,
): Promise<{ marked: number; unreadCount: number }> {
	return request(
		'/notifications/read-by-post',
		jsonInit('POST', { postId }),
		fetchImpl,
	)
}

export function markAllNotificationsRead(
	fetchImpl: typeof fetch = fetch,
): Promise<{ marked: number; unreadCount: 0 }> {
	return request('/notifications/read-all', jsonInit('POST'), fetchImpl)
}

export function listDigests(
	page: PageQuery = {},
	fetchImpl: typeof fetch = fetch,
): Promise<DigestPage> {
	return request(`/digests${pageSearch(page)}`, undefined, fetchImpl)
}

export function getDigest(
	digestId: string,
	fetchImpl: typeof fetch = fetch,
): Promise<DigestDetail> {
	return request(
		`/digests/${encodeURIComponent(digestId)}`,
		undefined,
		fetchImpl,
	)
}

/** Unread Posts across active Subscriptions (Subscriptions badge). */
export async function getUnreadTotal(
	userId: string,
	fetchImpl: typeof fetch = fetch,
): Promise<number> {
	const query = new URLSearchParams({ userId })
	const body = await request<{ unreadTotal: number }>(
		`/feed/unread-total?${query}`,
		undefined,
		fetchImpl,
	)
	return body.unreadTotal
}

export function previewUnsubscribe(
	token: string,
	fetchImpl: typeof fetch = fetch,
): Promise<UnsubscribeResult> {
	const query = new URLSearchParams({ token })
	return request(`/unsubscribe?${query}`, undefined, fetchImpl)
}

export function applyUnsubscribe(
	token: string,
	fetchImpl: typeof fetch = fetch,
): Promise<UnsubscribeResult> {
	return request('/unsubscribe', jsonInit('POST', { token }), fetchImpl)
}

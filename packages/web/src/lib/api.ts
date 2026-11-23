import { messages as m } from '#lib/i18n/en.ts'
export class ApiError extends Error {
	readonly status: number

	constructor(message: string, status: number) {
		super(message)
		this.status = status
	}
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

type FailureBody = {
	message?: string
}

/** One error policy for every API failure: long server errors become a generic message. */
function failure(body: FailureBody | null, status: number): ApiError {
	const message = body?.message ?? m.requestFailed
	if (status >= 500 && message.length > 180)
		return new ApiError(m.theAPIFailed, status)
	return new ApiError(message, status)
}

export function errorMessage(error: unknown): string {
	if (error instanceof ApiError) return error.message
	return m.requestFailed
}

export async function readAccount(
	fetchImpl: typeof fetch = fetch,
): Promise<{ account: Account | null; apiDown: boolean }> {
	try {
		const response = await fetchImpl('/auth/me', { credentials: 'include' })
		if (response.status === 401) return { account: null, apiDown: false }
		if (!response.ok) return { account: null, apiDown: true }
		const account = (await response.json()) as Account
		return { account, apiDown: false }
	} catch {
		return { account: null, apiDown: true }
	}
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
	return request('/auth/sign-out', { method: 'POST' }, fetchImpl)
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
		response = await fetchImpl(exportPaths[kind], { credentials: 'include' })
	} catch {
		throw new ApiError(m.theAPIIsNotRunning, 0)
	}
	if (!response.ok) {
		const body = (await response.json().catch(() => null)) as FailureBody | null
		throw failure(body, response.status)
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
	return request(
		'/account',
		{
			method: 'DELETE',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ confirmation }),
		},
		fetchImpl,
	)
}

async function request<T>(
	path: string,
	init: RequestInit | undefined,
	fetchImpl: typeof fetch,
): Promise<T> {
	let response: Response
	try {
		response = await fetchImpl(path, {
			...init,
			credentials: 'include',
		})
	} catch {
		throw new ApiError(m.theAPIIsNotRunning, 0)
	}

	const body = (await response.json().catch(() => null)) as
		(T & FailureBody) | null
	if (response.ok && body) return body
	if (response.ok) throw new ApiError(m.emptyResponse, response.status)
	throw failure(body, response.status)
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

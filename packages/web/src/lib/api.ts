import { browserAccountSync } from '#lib/auth/account-sync.ts'
import type { ErrorCode } from '../../../api/src/api/errorCodes.ts'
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

/** Why a request got no answer: the browser is offline, or the API or its proxy is down. */
function noAnswer(): 'offline' | 'unreachable' {
	if (typeof navigator !== 'undefined' && navigator.onLine === false)
		return 'offline'
	return 'unreachable'
}

function noResponse(): ApiError {
	return new ApiError(0, noAnswer())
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

/**
 * The failure's code: the API's own, else `unreachable` for a 5xx without the
 * API's failure body (a proxy answered: the API is not), else none.
 */
function failureCode(response: Response, body: FailureBody | null): string {
	if (typeof body?.error === 'string') return body.error
	if (response.status >= 500) return 'unreachable'
	return ''
}

/** Maps a failed response to an ApiError and announces an ended session. */
function failure(response: Response, body: FailureBody | null): ApiError {
	const code = failureCode(response, body)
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
	/** Global search is on for this deployment. */
	searchEnabled: boolean
	/** The reader's setting: global search also looks in the text of Posts. */
	searchText: boolean
}

export type SignInCodeRequest = { email: string }

export type SignInVerification = { email: string; code: string }

/** `confirmation` is the account's email as the reader typed it. */
export type AccountDeletion = { confirmation: string }

/** Previews, follows, unfollows or refreshes the Source behind a link. */
export type SourceLinkRequest = { userId: string; rawRssLink: string }

/** Without `read`, the state toggles. */
export type PostReadChange = { userId: string; postId: string; read?: boolean }

export type UnreadAmongRequest = { userId: string; postIds: string[] }

export type CollectionToggle = {
	userId: string
	postId: string
	collection: 'favorite' | 'later'
}

export type SourceKind = 'video' | 'podcast' | 'posts'

/** A Source's refresh state as readers see it; times are epoch milliseconds. */
export type RefreshState = {
	retryAt?: number
	error?: string
	dueAt?: number
	manualAt?: number
}

export type TimelineFeed = {
	refresh?: RefreshState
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
	/** Saved Push choice; applies only while Notify and the global Push channel are on. */
	notifyPush: boolean
	/** Loading the Source's older Posts; while `loading` it shows as refreshing. */
	olderPosts?: OlderPostsState
	/** The platform keeps only part of the Source's history. */
	partialHistory?: PartialHistory
	/** Hide Shorts; only for a Source that may hold Shorts. */
	hideShorts?: boolean
}

export type PartialHistory = 'medium' | 'twitch'

/** Where loading a Source's older Posts stands, as `source.olderPosts` reports it. */
export type OlderPostsState = 'loading' | 'complete' | 'failed' | 'unreachable'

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

/** One of the feeds a pasted web page offers. */
export type FeedChoice = { title: string; link: string }

/** What a pasted link leads to: a Source, or a page with several feeds. */
export type PreviewAnswer = PreviewFeed | { choices: FeedChoice[] }

/** A Post list row; lists never send Post content (`getPost` loads it). */
export type PostSummary = {
	postId: string
	rssLink: string
	title?: string
	link: string
	/** ISO time, or "" when the Source gave no readable date. */
	pubDate: string
	contentSnippet: string
	/** How long the Post takes, in seconds; absent while unknown. */
	lengthSeconds?: number
	imageUrl?: string
	read: boolean
	favoriteAt?: string
	laterAt?: string
	/** Where the reader stopped a video or podcast, in whole seconds. */
	playback?: Playback
	sourceTitle?: string
	kind?: SourceKind
	sourceUnavailable?: string
	canSubscribe: boolean
	subscribed: boolean
	/** A short social Post: its title is only the start of its plain text. */
	short?: boolean
	/** Why the Post is muted for the reader; absent when it is not. */
	muted?: MutedBy
}

export type MutedBy =
	{ reason: 'rule'; ruleId: string; phrase: string } | { reason: 'short' }

export type Playback = { position: number; duration: number }

/** An opened Post: its row plus its article HTML. */
export type OpenedPost = PostSummary & {
	content: string
	/** An RSS podcast episode's audio file, on its host's own site. */
	audioUrl?: string
	/** The content is the whole article, loaded from the Post's page. */
	fullArticle?: true
}

/** A Post as a row or as the opened Post (with `content`). */
export type FeedItem = PostSummary & { content?: string }

export type PostListName =
	'new' | 'subscription' | 'topic' | 'favorite' | 'later'

export type PostListOrder =
	| 'newest'
	| 'oldest'
	| 'favorited-newest'
	| 'favorited-oldest'
	| 'added-newest'
	| 'added-oldest'

/** Which Post list, and the filters that narrow it. */
export type PostListQuery = {
	list: PostListName
	rssLink?: string
	/** The Topic, for `list: 'topic'`: the Posts of every Subscription under it. */
	topicId?: string
	kind?: SourceKind
	search?: string
	unread?: boolean
	favorites?: boolean
	/** Show muted Posts too (Subscription and Topic lists). */
	muted?: boolean
	/** One Source within a collection. */
	source?: string
	/** Later only: how long its Posts take. */
	length?: LengthFilter
	/** Later only: its videos and episodes by how far the reader is. */
	progress?: ProgressFilter
}

/** Under 20 minutes, 20 to 60 minutes, over an hour. */
export type LengthFilter = 'short' | 'medium' | 'long'
export type ProgressFilter = 'not-started' | 'in-progress'

export type PostPage = {
	posts: PostSummary[]
	nextCursor: string | null
	/**
	 * Where the list ends so far: listing from it later returns Posts stored
	 * after the end since (older Posts that arrived while the reader waited).
	 */
	endCursor: string | null
	/** First page only: when the list loaded, for Mark all as read. */
	foundBefore?: string
	/** First page only: Posts in the list with its filters. */
	count?: number
	/** First page only: Posts in the list without its filters. */
	listCount?: number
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

/** Most actionable first: what the reader can fix, then what to wait out. */
const actionableKinds: FailureKind[] = [
	'invalid',
	'not-found',
	'forbidden',
	'rate-limited',
	'offline',
	'unreachable',
	'unavailable',
	'server',
	'signed-out',
]

/**
 * One reason for several failed requests: each distinct reason once, the most
 * actionable first.
 */
export function failuresMessage(errors: readonly unknown[]): string {
	const rank = (error: unknown) =>
		actionableKinds.indexOf(error instanceof ApiError ? error.kind : 'server')
	const reasons = [...errors]
		.sort((a, b) => rank(a) - rank(b))
		.map(errorMessage)
	return [...new Set(reasons)].join(' ')
}

/**
 * Why the account could not be read; the app shell shows it and retries.
 * `offline`, `unreachable` (no answer, or a proxy's page) and `unavailable` (the
 * API failed: 5xx) are faults that say nothing about the session.
 * `rate-limited` (429) and `refused` (404 or another 4xx) are answers that
 * don't confirm the account either.
 */
export type Connection =
	'offline' | 'unreachable' | 'unavailable' | 'rate-limited' | 'refused'

/** The signed-in account, or why it could not be read. */
export type AccountState = {
	account: Account | null
	connection: Connection | null
	/** How long the API asked to wait (`rate-limited`). */
	retryAfterSeconds?: number
}

const signedOutState: AccountState = { account: null, connection: null }

/** A fault, not an answer: the last confirmed account may be kept through it. */
function isFault(connection: Connection): boolean {
	return (
		connection === 'offline' ||
		connection === 'unreachable' ||
		connection === 'unavailable'
	)
}

/** The account state an `/auth/me` answer other than 200 stands for. */
async function accountFailure(response: Response): Promise<AccountState> {
	const down = (connection: Connection): AccountState => ({
		account: null,
		connection,
	})
	// 401 (with or without a code) and 403: this session isn't accepted.
	if (response.status === 401 || response.status === 403) return signedOutState
	const body = (await response.json().catch(() => null)) as FailureBody | null
	if (response.status === 429) {
		const retryAfter = retryAfterSeconds(response, body)
		if (retryAfter === undefined) return down('rate-limited')
		return { ...down('rate-limited'), retryAfterSeconds: retryAfter }
	}
	if (response.status < 500) return down('refused')
	if (failureCode(response, body) === 'unreachable') return down('unreachable')
	return down('unavailable')
}

/**
 * The signed-in account, or why it could not be read (see `Connection`). A
 * 401 or 403 means signed out. A fault other than being offline is retried
 * once after `retryDelayMs`, so a brief stall (e.g. a database pool timeout)
 * never reaches the reader.
 */
export async function readAccount(
	fetchImpl: typeof fetch = fetch,
	{ retryDelayMs = 400 }: { retryDelayMs?: number } = {},
): Promise<AccountState> {
	const attempt = async (): Promise<AccountState> => {
		let response: Response
		try {
			response = await fetchImpl(apiUrl('/auth/me'), {
				credentials: 'include',
			})
		} catch {
			return { account: null, connection: noAnswer() }
		}
		if (!response.ok) return accountFailure(response)
		const account = (await response.json().catch(() => null)) as Account | null
		if (!account) return { account: null, connection: 'unreachable' }
		return {
			// An API from before global search says nothing about it.
			account: {
				...account,
				searchEnabled: account.searchEnabled ?? false,
				searchText: account.searchText ?? true,
			},
			connection: null,
		}
	}
	const first = await attempt()
	// Answers and being offline are final; any other fault gets one more try.
	const { connection } = first
	if (!connection || connection === 'offline' || !isFault(connection))
		return first
	await new Promise((resolve) => setTimeout(resolve, retryDelayMs))
	return attempt()
}

/** The last account the API confirmed; a 401/403, signing in or out, or another tab doing so clears it. */
let knownAccount: Account | null = null

/**
 * The account for the app shell. Every confirmed account replaces the last
 * one. A fault (offline, unreachable or a 5xx) keeps the account the API last
 * confirmed, so it never drops a signed-in reader into the signed-out view; a
 * 5xx then shows no banner, and the reader's own loads offer Try again. A 429
 * or another refusal shows no account but keeps the session.
 */
export async function loadAccount(
	fetchImpl: typeof fetch = fetch,
	options?: { retryDelayMs?: number },
): Promise<AccountState> {
	const result = await readAccount(fetchImpl, options)
	if (!result.connection) {
		knownAccount = result.account
		return result
	}
	if (!knownAccount || !isFault(result.connection)) return result
	if (result.connection === 'unavailable')
		return { account: knownAccount, connection: null }
	return { account: knownAccount, connection: result.connection }
}

/** Signed out or deleted on purpose: the next account read starts fresh. */
export function forgetAccount() {
	knownAccount = null
}

/** Tabs tell each other when the account changes (see `createAccountSync`). */
const accountSync = browserAccountSync()
const accountChangeListeners = new Set<() => void>()
accountSync.listen(() => {
	forgetAccount()
	for (const listener of [...accountChangeListeners]) listener()
})

/** Another tab signed in or out: the account here is no longer known. */
export function onAccountChangedElsewhere(listener: () => void): () => void {
	accountChangeListeners.add(listener)
	return () => accountChangeListeners.delete(listener)
}

/** This tab changed the account: forget the old one here and tell the other tabs. */
function accountChanged<T>(result: T): T {
	forgetAccount()
	accountSync.announce()
	return result
}

export function requestSignInCode(
	email: string,
	fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true }> {
	return request(
		'/auth/sign-in/request',
		jsonInit<SignInCodeRequest>('POST', { email }),
		fetchImpl,
	)
}

export function verifySignInCode(
	email: string,
	code: string,
	fetchImpl: typeof fetch = fetch,
): Promise<Account> {
	return request<Account>(
		'/auth/sign-in/verify',
		jsonInit<SignInVerification>('POST', { email, code }),
		fetchImpl,
	).then(accountChanged)
}

/** With this browser's push address, it stops receiving the account's notifications too. */
export function signOut(
	fetchImpl: typeof fetch = fetch,
	pushEndpoint: string | null = null,
): Promise<{ ok: true }> {
	return request<{ ok: true }>(
		'/auth/sign-out',
		pushEndpoint ? jsonInit('POST', { pushEndpoint }) : { method: 'POST' },
		fetchImpl,
	).then(accountChanged)
}

export function previewFeed(
	userId: string,
	rawRssLink: string,
	fetchImpl: typeof fetch = fetch,
): Promise<PreviewAnswer> {
	return request(
		'/feed/preview',
		jsonInit<SourceLinkRequest>('POST', { userId, rawRssLink }),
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
		jsonInit<SourceLinkRequest>('POST', { userId, rawRssLink }),
		fetchImpl,
	)
}

export type MuteScope =
	| { kind: 'all' }
	/** Null once the Topic is deleted. */
	| { kind: 'topic'; topicId: string | null }
	| { kind: 'subscription'; rssLink: string }

/** A word or phrase that mutes the reader's matching new Posts. */
export type MuteRule = {
	id: string
	phrase: string
	field: 'title' | 'titleAndText'
	scope: MuteScope
	/** The Topic's name or the Source's title. */
	scopeName?: string
	/** Absent for a rule that lasts forever. */
	expiresAt?: string
	expired: boolean
	/** Posts it mutes now. */
	mutedCount: number
}

export type MuteDuration = '7d' | '30d' | 'forever'

export type MuteRuleInput = Pick<MuteRule, 'phrase' | 'field' | 'scope'>

/** Unread Posts muted at once; `markPostsUnread` with `batchId` undoes it. */
export type MutedBatch = { batchId: string; count: number }

export async function listMuteRules(
	fetchImpl: typeof fetch = fetch,
): Promise<MuteRule[]> {
	const { rules } = await request<{ rules: MuteRule[] }>(
		'/mute-rules',
		undefined,
		fetchImpl,
	)
	return rules
}

export function createMuteRule(
	input: MuteRuleInput & { duration: MuteDuration },
	fetchImpl: typeof fetch = fetch,
): Promise<{ ruleId: string } & MutedBatch> {
	return request('/mute-rules', jsonInit('POST', input), fetchImpl)
}

/** Without `duration` the rule's end stays. */
export async function editMuteRule(
	ruleId: string,
	input: MuteRuleInput & { duration?: MuteDuration },
	fetchImpl: typeof fetch = fetch,
): Promise<void> {
	await request(
		`/mute-rules/${encodeURIComponent(ruleId)}`,
		jsonInit('PUT', input),
		fetchImpl,
	)
}

export function deleteMuteRule(
	ruleId: string,
	fetchImpl: typeof fetch = fetch,
): Promise<{ unmuted: number }> {
	return request(
		`/mute-rules/${encodeURIComponent(ruleId)}`,
		{ method: 'DELETE' },
		fetchImpl,
	)
}

/** Brings one muted Post back as a normal read Post. */
export async function unmutePost(
	postId: string,
	fetchImpl: typeof fetch = fetch,
): Promise<void> {
	await request('/mute-rules/unmute', jsonInit('POST', { postId }), fetchImpl)
}

/** `muted`: the unread Shorts muted by turning it on. */
export function setHideShorts(
	rssLink: string,
	hide: boolean,
	fetchImpl: typeof fetch = fetch,
): Promise<{ muted?: MutedBatch }> {
	return request(
		'/mute-rules/hide-shorts',
		jsonInit('POST', { rssLink, hide }),
		fetchImpl,
	)
}

/** What a picked file holds, before anything is imported. */
export type ImportSummary = {
	feeds: number
	groups: number
	alreadySubscribed: number
}

export type ImportEntry = {
	link: string
	title?: string
	/** Absent until its turn came. */
	outcome?: 'subscribed' | 'alreadySubscribed' | 'failed'
	error?: ErrorCode
}

/** The reader's latest import, running or finished. */
export type ImportRun = {
	id: string
	startedAt: string
	finishedAt?: string
	total: number
	done: number
	subscribed: number
	alreadySubscribed: number
	failed: number
	entries: ImportEntry[]
}

export function previewImport(
	file: string,
	fetchImpl: typeof fetch = fetch,
): Promise<ImportSummary> {
	return request('/import/preview', jsonInit('POST', { file }), fetchImpl)
}

export async function startImport(
	file: string,
	fetchImpl: typeof fetch = fetch,
): Promise<ImportRun> {
	const { run } = await request<{ run: ImportRun }>(
		'/import',
		jsonInit('POST', { file }),
		fetchImpl,
	)
	return run
}

export async function getImport(
	fetchImpl: typeof fetch = fetch,
): Promise<ImportRun | null> {
	const { run } = await request<{ run: ImportRun | null }>(
		'/import',
		undefined,
		fetchImpl,
	)
	return run
}

export async function retryImport(
	fetchImpl: typeof fetch = fetch,
): Promise<ImportRun> {
	const { run } = await request<{ run: ImportRun }>(
		'/import/retry',
		jsonInit('POST'),
		fetchImpl,
	)
	return run
}

export function unsubscribeFromSource(
	userId: string,
	rawRssLink: string,
	fetchImpl: typeof fetch = fetch,
): Promise<{ rssLink: string }> {
	const query = new URLSearchParams({
		userId,
		rawRssLink,
	} satisfies SourceLinkRequest)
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

function postListParams(userId: string, query: PostListQuery) {
	const params = new URLSearchParams({ userId, list: query.list })
	if (query.rssLink) params.set('rssLink', query.rssLink)
	if (query.topicId) params.set('topicId', query.topicId)
	if (query.kind) params.set('kind', query.kind)
	if (query.search?.trim()) params.set('search', query.search.trim())
	if (query.unread) params.set('unread', '1')
	if (query.favorites) params.set('favorites', '1')
	if (query.muted) params.set('muted', '1')
	if (query.source) params.set('source', query.source)
	if (query.length) params.set('length', query.length)
	if (query.progress) params.set('progress', query.progress)
	return params
}

/** One page of 50 Posts; pass the previous page's `nextCursor` as `cursor`. */
export async function listPosts(
	userId: string,
	query: PostListQuery,
	page: { order?: PostListOrder; cursor?: string } = {},
	fetchImpl: typeof fetch = fetch,
): Promise<PostPage> {
	const params = postListParams(userId, query)
	if (page.order) params.set('order', page.order)
	if (page.cursor) params.set('cursor', page.cursor)
	const { ok: _ok, ...body } = await request<PostPage & { ok: true }>(
		`/feed/posts?${params}`,
		undefined,
		fetchImpl,
	)
	return body
}

/** A part of a result's text; `hit` marks what the search matched. */
export type SearchPiece = { text: string; hit: boolean }

export type SearchResult = {
	post: PostSummary
	title: SearchPiece[]
	/** Where the text matched; empty when only titles are searched. */
	excerpt: SearchPiece[]
}

export type SearchOrder = 'best' | 'newest' | 'oldest'

/** A global search over every Post the reader may see. */
export type SearchRequest = {
	q: string
	kind?: SourceKind
	source?: string
	order?: SearchOrder
	limit?: number
	cursor?: string
}

export type SearchResultPage = {
	results: SearchResult[]
	nextCursor: string | null
	count: number
	/** Nothing matched exactly: these Posts have similar words. */
	approximate: boolean
}

/** The words travel in the body, so no log or address on the way keeps them. */
export async function searchPosts(
	search: SearchRequest,
	options: { signal?: AbortSignal } = {},
	fetchImpl: typeof fetch = fetch,
): Promise<SearchResultPage> {
	const { ok: _ok, ...body } = await request<SearchResultPage & { ok: true }>(
		'/search/posts',
		{ ...jsonInit<SearchRequest>('POST', search), signal: options.signal },
		fetchImpl,
	)
	return body
}

/** A list whose end can bring older Posts sooner. */
export type ListEndQuery = Pick<PostListQuery, 'rssLink' | 'topicId'> & {
	list: 'subscription' | 'topic'
}

/**
 * The reader reached the end of a Subscription's or a Topic's list: the next
 * page of each of its Sources still loading older Posts comes sooner. Returns
 * those Sources.
 */
export async function reachListEnd(
	userId: string,
	query: ListEndQuery,
	fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
	const body = await request<{ ok: true; loading: string[] }>(
		'/feed/posts/end',
		{
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				userId,
				list: query.list,
				...(query.rssLink ? { rssLink: query.rssLink } : {}),
				...(query.topicId ? { topicId: query.topicId } : {}),
			}),
		},
		fetchImpl,
	)
	return body.loading
}

/** Opening a Post loads its content. */
export async function getPost(
	userId: string,
	postId: string,
	fetchImpl: typeof fetch = fetch,
): Promise<OpenedPost> {
	const params = new URLSearchParams({ userId, postId })
	const body = await request<{ post: OpenedPost }>(
		`/feed/post?${params}`,
		undefined,
		fetchImpl,
	)
	return body.post
}

export type ArticleAnswer = 'loading' | 'ready' | 'none'

/** The reader opened a Post: loads its full article if its feed sends only summaries. */
export async function askForArticle(
	userId: string,
	postId: string,
	fetchImpl: typeof fetch = fetch,
): Promise<ArticleAnswer> {
	const body = await request<{ article: ArticleAnswer }>(
		'/feed/post/article',
		{
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ userId, postId }),
		},
		fetchImpl,
	)
	return body.article
}

/** Mark all as read; returns the batch Undo names and how many Posts it changed. */
export async function markListRead(
	userId: string,
	query: Omit<PostListQuery, 'unread' | 'muted'> & { foundBefore: string },
	fetchImpl: typeof fetch = fetch,
): Promise<{ batchId: string; count: number }> {
	const { ok: _ok, ...body } = await request<{
		ok: true
		batchId: string
		count: number
	}>(
		'/feed/posts/read',
		{
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ userId, ...query }),
		},
		fetchImpl,
	)
	return body
}

/** Undo of Mark all as read: the Posts of that batch become unread again. */
export async function markPostsUnread(
	userId: string,
	batchId: string,
	fetchImpl: typeof fetch = fetch,
): Promise<{ count: number }> {
	const { ok: _ok, ...body } = await request<{ ok: true; count: number }>(
		'/feed/posts/unread',
		{
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ userId, batchId }),
		},
		fetchImpl,
	)
	return body
}

/** Sets a Post's read state (closing an article reads it, whatever another tab did). */
export function setPostRead(
	userId: string,
	postId: string,
	read: boolean,
	fetchImpl: typeof fetch = fetch,
): Promise<{ postId: string; read: boolean }> {
	return request(
		'/feed/items/read',
		jsonInit<PostReadChange>('POST', { userId, postId, read }),
		fetchImpl,
	)
}

/** Posts one `unreadAmong` request may ask about. */
const UNREAD_AMONG_LIMIT = 500

/** Which of these Posts are unread; the others are read or gone. */
export async function unreadAmong(
	userId: string,
	postIds: string[],
	fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
	const unread: string[] = []
	for (let from = 0; from < postIds.length; from += UNREAD_AMONG_LIMIT) {
		const asked = postIds.slice(from, from + UNREAD_AMONG_LIMIT)
		const body = await request<{ ok: true; unread: string[] }>(
			'/feed/posts/unread-among',
			jsonInit<UnreadAmongRequest>('POST', { userId, postIds: asked }),
			fetchImpl,
		)
		unread.push(...body.unread)
	}
	return unread
}

export function toggleRead(
	userId: string,
	postId: string,
	fetchImpl: typeof fetch = fetch,
): Promise<{ postId: string; read: boolean }> {
	return request(
		'/feed/items/read',
		jsonInit<PostReadChange>('POST', { userId, postId }),
		fetchImpl,
	)
}

/**
 * Saves where the reader stopped a video or podcast; about 90% reads the Post.
 * `keepalive` lets the save outlive the page when the reader leaves.
 */
export function savePlayback(
	input: { userId: string; postId: string; playback: Playback },
	options: { keepalive?: boolean } = {},
	fetchImpl: typeof fetch = fetch,
): Promise<{
	postId: string
	read: boolean
	/** This save reached about 90% and read the Post. */
	finished: boolean
	playback: Playback
}> {
	return request(
		'/feed/items/playback',
		{
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				userId: input.userId,
				postId: input.postId,
				...input.playback,
			}),
			keepalive: options.keepalive ?? false,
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
		jsonInit<AccountDeletion>('DELETE', { confirmation }),
		fetchImpl,
	).then(accountChanged)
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

/** A Post's Favorite and Later after a toggle; a missing timestamp means off. */
export type CollectionState = {
	postId: string
	favoriteAt?: string
	laterAt?: string
}

export function toggleCollection(
	userId: string,
	postId: string,
	collection: 'favorite' | 'later',
): Promise<CollectionState> {
	return request(
		'/feed/items/collection',
		jsonInit<CollectionToggle>('POST', { userId, postId, collection }),
		fetch,
	)
}

/** Refreshes a Source; the client loads its Subscriptions again instead of reading the answer. */
export function refreshFeed(
	userId: string,
	rawRssLink: string,
): Promise<unknown> {
	return request(
		'/feed/refresh',
		jsonInit<SourceLinkRequest>('POST', { userId, rawRssLink }),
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
	/** Saved Digest Push choice; applies only while `channels.push` is on. */
	push: boolean
}

export type NotificationSettings = {
	/** IANA time zone; null until detected or chosen. */
	timezone: string | null
	/**
	 * Global channels; in-app is always on. Push (notifications from the browser
	 * or phone, also while the app is closed) is null when the server has none.
	 */
	channels: { email: boolean; push: boolean | null }
	digest: DigestSettings
	/** Global search also looks in the text of Posts. */
	search: { text: boolean }
}

export type SubscriptionNotify = {
	rssLink: string
	feedTitle?: string
	kind?: SourceKind
	imageUrl?: string
	notify: boolean
	/** Saved Email choice, even while masked by the global Email channel. */
	email: boolean
	/** Saved Push choice, even while masked by the global Push channel. */
	push: boolean
}

/** A browser that receives this account's push notifications. */
export type PushDeviceView = {
	deviceId: string
	/** Its push address: a browser recognises itself by it. */
	endpoint: string
	/** From the User-Agent, for example "Firefox" and "Android"; null when unknown. */
	browser: string | null
	os: string | null
	createdAt: string
}

export type PushDevices = {
	/** What a browser subscribes with; null when the server has no Push. */
	publicKey: string | null
	/** Newest first. */
	devices: PushDeviceView[]
	/** Browsers whose push address no longer works; ones their reader removed are in neither list. */
	gone?: { deviceId: string; endpoint: string }[]
}

/** What a browser's `PushSubscription` holds. */
export type PushRegistration = {
	endpoint: string
	keys: { p256dh: string; auth: string }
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

/** Of two counts for one account, the one with the higher sequence is newer. */
export type UnreadNotificationCount = {
	unreadCount: number
	unreadSequence: number
}

/** The first page includes the unread count. */
export type NotificationPage = {
	notifications: NotificationItem[]
	/** Null on the last page. */
	nextCursor: string | null
} & Partial<UnreadNotificationCount>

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
	short?: boolean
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

/** `jsonInit<Body>` checks the body against a type `api-contracts.check.ts` compares. */
function jsonInit<Body = unknown>(method: string, body?: Body): RequestInit {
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
	channels: { email?: boolean; push?: boolean },
	fetchImpl: typeof fetch = fetch,
): Promise<NotificationSettings> {
	const body = await request<{ settings: NotificationSettings }>(
		'/settings/channels',
		jsonInit('PUT', channels),
		fetchImpl,
	)
	return body.settings
}

export async function updateSearchSettings(
	search: { text: boolean },
	fetchImpl: typeof fetch = fetch,
): Promise<NotificationSettings> {
	const body = await request<{ settings: NotificationSettings }>(
		'/settings/search',
		jsonInit('PUT', search),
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

/** Turning Notify on without a channel's choice preselects the enabled global channels. */
export async function updateSubscriptionNotify(
	change: {
		rssLink: string
		notify?: boolean
		email?: boolean
		push?: boolean
	},
	fetchImpl: typeof fetch = fetch,
): Promise<SubscriptionNotify> {
	const body = await request<{ subscription: SubscriptionNotify }>(
		'/settings/subscriptions/notify',
		jsonInit('PATCH', change),
		fetchImpl,
	)
	return body.subscription
}

/** The browsers registered for Push, and the key a new one subscribes with. */
export function listPushDevices(
	fetchImpl: typeof fetch = fetch,
): Promise<PushDevices> {
	return request('/push/devices', undefined, fetchImpl)
}

/** Registers the calling browser; again for a known endpoint updates it. */
export async function registerPushDevice(
	registration: PushRegistration,
	fetchImpl: typeof fetch = fetch,
): Promise<PushDeviceView> {
	const body = await request<{ device: PushDeviceView }>(
		'/push/devices',
		jsonInit('PUT', registration),
		fetchImpl,
	)
	return body.device
}

export function removePushDevice(
	deviceId: string,
	fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true }> {
	return request(
		`/push/devices/${encodeURIComponent(deviceId)}`,
		{ method: 'DELETE' },
		fetchImpl,
	)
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

/** The account's own keys by action id; other actions use the catalog defaults. */
export type ShortcutSettings = { custom: Record<string, string> }

export async function getShortcuts(
	fetchImpl: typeof fetch = fetch,
): Promise<ShortcutSettings> {
	const body = await request<{ shortcuts: ShortcutSettings }>(
		'/settings/shortcuts',
		undefined,
		fetchImpl,
	)
	return body.shortcuts
}

/** 409 `shortcut-conflict` when another action uses the key (the client checks first). */
export async function updateShortcut(
	action: string,
	binding: string,
	fetchImpl: typeof fetch = fetch,
): Promise<ShortcutSettings> {
	const body = await request<{ shortcuts: ShortcutSettings }>(
		`/settings/shortcuts/${encodeURIComponent(action)}`,
		jsonInit('PUT', { binding }),
		fetchImpl,
	)
	return body.shortcuts
}

export async function resetShortcut(
	action: string,
	fetchImpl: typeof fetch = fetch,
): Promise<ShortcutSettings> {
	const body = await request<{ shortcuts: ShortcutSettings }>(
		`/settings/shortcuts/${encodeURIComponent(action)}`,
		jsonInit('DELETE'),
		fetchImpl,
	)
	return body.shortcuts
}

export async function resetAllShortcuts(
	fetchImpl: typeof fetch = fetch,
): Promise<ShortcutSettings> {
	const body = await request<{ shortcuts: ShortcutSettings }>(
		'/settings/shortcuts',
		jsonInit('DELETE'),
		fetchImpl,
	)
	return body.shortcuts
}

export function listNotifications(
	page: PageQuery = {},
	fetchImpl: typeof fetch = fetch,
): Promise<NotificationPage> {
	return request(`/notifications${pageSearch(page)}`, undefined, fetchImpl)
}

export function getUnreadNotificationCount(
	fetchImpl: typeof fetch = fetch,
): Promise<UnreadNotificationCount> {
	return request('/notifications/unread-count', undefined, fetchImpl)
}

export function markNotificationRead(
	notificationId: string,
	fetchImpl: typeof fetch = fetch,
): Promise<
	{ notificationId: string; readAt: string } & UnreadNotificationCount
> {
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
): Promise<{ marked: number } & UnreadNotificationCount> {
	return request(
		'/notifications/read-by-post',
		jsonInit('POST', { postId }),
		fetchImpl,
	)
}

export function markAllNotificationsRead(
	fetchImpl: typeof fetch = fetch,
): Promise<{ marked: number } & Partial<UnreadNotificationCount>> {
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

/** A Topic: one of the reader's own nested folders of Subscriptions. */
export type TopicNode = {
	id: string
	/** Null at the root. */
	parentId: string | null
	name: string
	/** Order among the Topics of the same parent ("Organized list"). */
	position: number
}

export type SubscriptionPlace = {
	rssLink: string
	/** Null at the root. */
	topicId: string | null
	/** Order among the Subscriptions of the same Topic. */
	position: number
}

/** Every Topic and the place of each active Subscription. */
export type TopicTree = {
	revision: string
	topics: TopicNode[]
	subscriptions: SubscriptionPlace[]
}

/** Where a move puts an item: a Topic (null for the root) and its index there. */
export type TopicDestination = { parentId: string | null; index?: number }

/**
 * The structure dialog's draft: every Topic it shows, in order, the
 * Subscriptions in order, and the Topics it deletes (only those are deleted).
 */
export type TopicStructure = {
	revision: string
	topics: { id: string; parentId: string | null; name: string }[]
	subscriptions: { rssLink: string; topicId: string | null }[]
	deletedTopicIds: string[]
}

async function topicTree(
	path: string,
	init: RequestInit | undefined,
	fetchImpl: typeof fetch,
): Promise<TopicTree> {
	return (await request<{ tree: TopicTree }>(path, init, fetchImpl)).tree
}

export function getTopics(fetchImpl: typeof fetch = fetch): Promise<TopicTree> {
	return topicTree('/topics', undefined, fetchImpl)
}

export function createTopic(
	input: { name: string; parentId: string | null; rssLink?: string },
	fetchImpl: typeof fetch = fetch,
): Promise<TopicTree> {
	return topicTree('/topics', jsonInit('POST', input), fetchImpl)
}

export function renameTopic(
	topicId: string,
	name: string,
	fetchImpl: typeof fetch = fetch,
): Promise<TopicTree> {
	return topicTree(
		`/topics/${encodeURIComponent(topicId)}`,
		jsonInit('PATCH', { name }),
		fetchImpl,
	)
}

/** Moves a Topic with everything under it. */
export function moveTopic(
	topicId: string,
	to: TopicDestination,
	fetchImpl: typeof fetch = fetch,
): Promise<TopicTree> {
	return topicTree(
		`/topics/${encodeURIComponent(topicId)}/move`,
		jsonInit('POST', to),
		fetchImpl,
	)
}

/** Moves a Subscription into a Topic, or to the root. */
export function moveSubscriptionToTopic(
	rssLink: string,
	to: TopicDestination,
	fetchImpl: typeof fetch = fetch,
): Promise<TopicTree> {
	return topicTree(
		'/topics/subscriptions/move',
		jsonInit('POST', { rssLink, ...to }),
		fetchImpl,
	)
}

/** Deletes a Topic: what it holds moves up one level and stays subscribed. */
export function deleteTopic(
	topicId: string,
	fetchImpl: typeof fetch = fetch,
): Promise<TopicTree> {
	return topicTree(
		`/topics/${encodeURIComponent(topicId)}`,
		jsonInit('DELETE'),
		fetchImpl,
	)
}

export function saveTopicStructure(
	structure: TopicStructure,
	fetchImpl: typeof fetch = fetch,
): Promise<TopicTree> {
	return topicTree('/topics', jsonInit('PUT', structure), fetchImpl)
}

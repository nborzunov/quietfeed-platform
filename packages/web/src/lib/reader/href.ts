import type { SourceKind } from '#lib/api.ts'

export type KindFilter = 'all' | SourceKind

export function kindFromParam(value: string | null): KindFilter {
	if (value === 'video' || value === 'podcast' || value === 'posts')
		return value
	return 'all'
}

/** The mobile Subscriptions list; desktop shows it beside New posts. */
export const SUBSCRIPTIONS_VIEW = 'subscriptions'

/** A Topic's Post list is the view `topic:<id>`. */
const TOPIC_VIEW_PREFIX = 'topic:'

export function topicView(topicId: string): string {
	return `${TOPIC_VIEW_PREFIX}${topicId}`
}

/** The Topic a view opens, or null for any other view. */
export function topicIdOf(view: string): string | null {
	return view.startsWith(TOPIC_VIEW_PREFIX)
		? view.slice(TOPIC_VIEW_PREFIX.length) || null
		: null
}

/** Query flag that opens a Source with the Unread filter on (notifications, emails). */
export const UNREAD_PARAM = 'unread'
/** Opens Add a subscription on arrival, for pages outside the reader (the shell's Add). */
export const ADD_PARAM = 'add'
export const ADD_SOURCE_HREF = `/?${ADD_PARAM}=1`

export function readerHref(input: {
	kind: KindFilter
	source?: string
	post?: string
	/** Turns the Unread filter on when the view opens. */
	unread?: boolean
}): string {
	const params = new URLSearchParams()
	if (input.kind !== 'all') params.set('kind', input.kind)
	if (input.source) params.set('source', routeKey(input.source))
	if (input.post) params.set('post', routeKey(input.post))
	if (input.unread) params.set(UNREAD_PARAM, '1')
	const query = params.toString()
	if (query.length === 0) return '/'
	return `/?${query}`
}

export function unreadFromParam(value: string | null): boolean {
	return value === '1'
}

/** Stable compact references, resolved from API data rather than browser storage. */
export function routeKey(value: string): string {
	if (!/^https?:\/\//i.test(value)) return value
	let hash = 14695981039346656037n
	for (const char of value) {
		hash ^= BigInt(char.codePointAt(0)!)
		hash = BigInt.asUintN(64, hash * 1099511628211n)
	}
	return `r_${hash.toString(36)}`
}

export function resolveRouteKey(
	value: string,
	candidates: string[],
): string | null {
	if (candidates.includes(value) || !value.startsWith('r_')) return value
	const matches = [...new Set(candidates)].filter(
		(candidate) => routeKey(candidate) === value,
	)
	return matches.length === 1 ? matches[0] : null
}

/** Route keys of Posts this browser has listed, so opening one needs no lookup. */
const knownPostKeys = new Map<string, string>()

export function rememberPostKeys(postIds: Iterable<string>) {
	for (const postId of postIds) {
		const key = routeKey(postId)
		if (key !== postId) knownPostKeys.set(key, postId)
	}
}

/** A Post route key as its id, when this browser has listed it. */
export function knownPostId(value: string): string | undefined {
	if (!value.startsWith('r_')) return value
	return knownPostKeys.get(value)
}

import type { SourceKind } from '#lib/api.ts'

export type KindFilter = 'all' | SourceKind

export function kindFromParam(value: string | null): KindFilter {
	if (value === 'video' || value === 'podcast' || value === 'posts')
		return value
	return 'all'
}

/** Query flag that opens a Source with the Unread filter on (notifications, emails). */
export const UNREAD_PARAM = 'unread'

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

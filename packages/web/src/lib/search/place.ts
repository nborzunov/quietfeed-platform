import type { SearchOrder, TimelineFeed } from '../api.ts'
import { kindFromParam, routeKey, type KindFilter } from '../reader/href.ts'
import { sourceKind } from '../reader/text.ts'

/** Where the reader is in global search, as the page's address keeps it. */
export type SearchPlace = {
	/** The words as typed: a space at the end finishes the last one. */
	q: string
	kind: KindFilter
	/** A Source's link, or its compact key when read from an address; '' for all. */
	source: string
	sort: SearchOrder
	/** The open Post's id. */
	post: string
}

export const SEARCH_PATH = '/search'
/** A search waits for a pause in typing. */
export const TYPING_PAUSE_MS = 250
/** The longest search the API takes; a longer paste is cut. */
export const MAX_QUERY_LENGTH = 500

export function searchHref(place: Partial<SearchPlace>): string {
	const params = new URLSearchParams()
	if (place.q?.trim()) params.set('q', place.q)
	if (place.kind && place.kind !== 'all') params.set('kind', place.kind)
	if (place.source) params.set('source', routeKey(place.source))
	if (place.sort && place.sort !== 'best') params.set('sort', place.sort)
	if (place.post) params.set('post', place.post)
	const query = params.toString()
	return query ? `${SEARCH_PATH}?${query}` : SEARCH_PATH
}

export function sortFromParam(value: string | null): SearchOrder {
	return value === 'newest' || value === 'oldest' ? value : 'best'
}

export function searchPlace(url: {
	searchParams: Pick<URLSearchParams, 'get'>
}): SearchPlace {
	const param = (name: string) => url.searchParams.get(name)
	return {
		q: (param('q') ?? '').slice(0, MAX_QUERY_LENGTH),
		kind: kindFromParam(param('kind')),
		source: param('source') ?? '',
		sort: sortFromParam(param('sort')),
		post: param('post') ?? '',
	}
}

/** The place with a change; of a Source and a Kind that don't fit each other, the changed one stays. */
export function fittingPlace(
	place: SearchPlace,
	change: Partial<SearchPlace>,
	feeds: Pick<TimelineFeed, 'rssLink' | 'kind'>[],
): SearchPlace {
	const next = { ...place, ...change }
	if (next.kind === 'all' || !next.source) return next
	const feed = feeds.find(({ rssLink }) => rssLink === next.source)
	if (feed && sourceKind(feed.kind) === next.kind) return next
	return change.source && !change.kind
		? { ...next, kind: 'all' }
		: { ...next, source: '' }
}

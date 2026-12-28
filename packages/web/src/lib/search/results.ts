import { writable } from 'svelte/store'
import * as api from '../api.ts'
import type { PostSummary, SearchRequest, SearchResult } from '../api.ts'

/** What to search for; the page adds filters and an order to the words. */
export type SearchQuery = Pick<SearchRequest, 'q' | 'kind' | 'source' | 'order'>

export type SearchResultsState = {
	results: SearchResult[]
	/** Every match, not only the loaded ones. */
	count: number
	/** Nothing matched exactly: these are similar words. */
	approximate: boolean
	hasMore: boolean
	/** The search the results answer; null before the first answer. */
	answered: SearchQuery | null
	/** A search is under way; until it answers, the earlier results stay. */
	loading: boolean
	/** `down`: search itself is unavailable, while the rest of the app works. */
	error: { down: boolean; message: string } | null
	loadingMore: boolean
	moreError: string | null
}

const empty = (): SearchResultsState => ({
	results: [],
	count: 0,
	approximate: false,
	hasMore: false,
	answered: null,
	loading: false,
	error: null,
	loadingMore: false,
	moreError: null,
})

const same = (a: SearchQuery | null, b: SearchQuery) =>
	a !== null &&
	a.q === b.q &&
	a.kind === b.kind &&
	a.source === b.source &&
	a.order === b.order

const hasCode = (error: unknown, code: string) =>
	error instanceof api.ApiError && error.code === code

/** How long a failed refresh waits before it tries again. */
export const REFRESH_RETRY_MS = 5_000

export type SearchResults = ReturnType<typeof createSearchResults>

/**
 * One search's requests and pages, shared by the overlay and the page. A newer
 * search cancels the older one, and an answer that comes too late is dropped.
 */
export function createSearchResults(options: {
	/** Results per request. */
	limit: number
	search?: typeof api.searchPosts
}) {
	const search = options.search ?? api.searchPosts
	const state = writable(empty())
	let current = empty()
	state.subscribe((value) => {
		current = value
	})
	const update = (change: Partial<SearchResultsState>) =>
		state.update((value) => ({ ...value, ...change }))
	/** The search asked for last. */
	let query: SearchQuery | null = null
	let cursor: string | null = null
	let request: AbortController | null = null
	/** Counts first pages asked for: their answers replace every result. */
	let loads = 0
	/** Counts read states set here, so a refresh never replaces a newer one. */
	let reads = 0
	const readAt = new Map<string, number>()
	/** Counts changes elsewhere that `refresh` was told of. */
	let changesElsewhere = 0
	let refreshing = false

	/** Cancels what is under way and starts a request of its own. */
	function begin(): AbortController {
		request?.abort()
		request = new AbortController()
		return request
	}

	async function load(next: SearchQuery) {
		loads += 1
		const mine = begin()
		update({ loading: true, error: null, loadingMore: false, moreError: null })
		try {
			const page = await search(
				{ ...next, limit: options.limit },
				{ signal: mine.signal },
			)
			if (mine !== request) return
			cursor = page.nextCursor
			state.set({
				...empty(),
				results: page.results,
				count: page.count,
				approximate: page.approximate,
				hasMore: page.nextCursor !== null,
				answered: next,
			})
		} catch (error) {
			if (mine !== request) return
			cursor = null
			state.set({
				...empty(),
				error: {
					down: hasCode(error, 'search-unavailable'),
					message: api.errorMessage(error),
				},
			})
		}
	}

	/**
	 * Asks for the shown results again and takes over only their read state, so
	 * they stay where they are. `stale`: they were replaced meanwhile.
	 */
	async function reread(
		asked: SearchQuery,
	): Promise<'done' | 'stale' | 'failed'> {
		const mine = loads
		const since = reads
		const missing = new Set(current.results.map(({ post }) => post.postId))
		const read = new Map<string, boolean>()
		// Newer matches may have pushed the last ones further down.
		let pages = Math.ceil(missing.size / options.limit) + 2
		let next: string | null = null
		let failed = false
		try {
			while (missing.size > 0 && pages-- > 0) {
				const page: api.SearchResultPage = await search({
					...asked,
					limit: options.limit,
					...(next ? { cursor: next } : {}),
				})
				if (mine !== loads) return 'stale'
				for (const { post } of page.results) {
					read.set(post.postId, post.read)
					missing.delete(post.postId)
				}
				next = page.nextCursor
				if (!next) break
			}
		} catch {
			failed = true
		}
		if (mine !== loads) return 'stale'
		update({
			results: current.results.map((result) => {
				const { postId } = result.post
				const fresh = read.get(postId)
				if (fresh === undefined || (readAt.get(postId) ?? 0) > since)
					return result
				return { ...result, post: { ...result.post, read: fresh } }
			}),
		})
		return failed ? 'failed' : 'done'
	}

	/**
	 * Many Posts were read or unread elsewhere. One refresh runs at a time, and
	 * starts over when another change came meanwhile. A failed one is quiet: it
	 * tries twice more.
	 */
	async function refresh() {
		changesElsewhere += 1
		// An answer on its way may be from before the change.
		if (current.loading && query) return void load(query)
		if (refreshing) return
		refreshing = true
		/** Failed attempts in a row for the change `failing`. */
		let failures = 0
		let failing = 0
		for (let done = 0; query && done !== changesElsewhere;) {
			const target = changesElsewhere
			const outcome = await reread(query)
			if (outcome === 'done') done = target
			if (outcome !== 'failed') continue
			// Each change gets attempts of its own.
			failures = target === failing ? failures + 1 : 1
			failing = target
			if (failures >= 3 && target === changesElsewhere) break
			await new Promise((resolve) => setTimeout(resolve, REFRESH_RETRY_MS))
		}
		refreshing = false
	}

	function clear() {
		loads += 1
		request?.abort()
		request = null
		query = null
		cursor = null
		state.set(empty())
	}

	return {
		subscribe: state.subscribe,
		/** Searches, unless this search is already shown or under way. */
		show(next: SearchQuery) {
			if (!next.q.trim()) return clear()
			if (same(query, next)) return
			query = next
			void load(next)
		},
		/** The same search again: after a failure, or because Posts changed elsewhere. */
		retry() {
			if (query) void load(query)
		},
		refresh,
		/** The next page. After a failed one only the reader's own Try again asks. */
		async loadMore({ retry = false }: { retry?: boolean } = {}) {
			if (!query || !cursor || current.loading || current.loadingMore) return
			if (current.moreError && !retry) return
			const asked = query
			const before = changesElsewhere
			const mine = begin()
			update({ loadingMore: true, moreError: null })
			try {
				const page = await search(
					{ ...asked, limit: options.limit, cursor },
					{ signal: mine.signal },
				)
				if (mine !== request) return
				cursor = page.nextCursor
				// The index may change between pages: a Post can come twice.
				const known = new Set(current.results.map(({ post }) => post.postId))
				update({
					results: [
						...current.results,
						...page.results.filter(({ post }) => !known.has(post.postId)),
					],
					hasMore: page.nextCursor !== null,
					loadingMore: false,
				})
				// This page may be from before that change.
				if (before !== changesElsewhere) void refresh()
			} catch (error) {
				if (mine !== request) return
				// Where search looks was changed since: these pages can't continue.
				if (hasCode(error, 'invalid-cursor')) return void load(asked)
				update({ loadingMore: false, moreError: api.errorMessage(error) })
			}
		},
		/** The reader read or marked a Post: its result shows it and stays. */
		patch(
			postId: string,
			change: Partial<
				Pick<PostSummary, 'read' | 'favoriteAt' | 'laterAt' | 'playback'>
			>,
		) {
			if ('read' in change) readAt.set(postId, ++reads)
			update({
				results: current.results.map((result) => {
					if (result.post.postId !== postId) return result
					const post = { ...result.post, ...change }
					if (!post.favoriteAt) delete post.favoriteAt
					if (!post.laterAt) delete post.laterAt
					return { ...result, post }
				}),
			})
		},
		clear,
	}
}

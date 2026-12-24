import { get, writable } from 'svelte/store'
import type * as api from '../api.ts'
import {
	MAX_QUERY_LENGTH,
	SEARCH_PATH,
	searchHref,
	TYPING_PAUSE_MS,
} from './place.ts'
import { createSearchResults } from './results.ts'

/** Results the overlay shows; the page has the rest. */
const OVERLAY_RESULTS = 5

export type SearchOverlayView = {
	open: boolean
	typed: string
	/** The chosen result's index, -1 for none. */
	active: number
	/** The search page is on its way, or took over: the overlay stays until then and ends without its close animation. */
	leaving: boolean
}

const closed = (typed = ''): SearchOverlayView => ({
	open: false,
	typed,
	active: -1,
	leaving: false,
})

/**
 * Global search over any page: words, five results, and the way to the search
 * page. Phones go to the page directly, and the page itself answers instead of
 * the overlay while it is open (`onPage`).
 */
export function createSearchOverlay(
	options: {
		/** The window has room for the overlay (from 48rem). */
		wide?: () => boolean
		search?: typeof api.searchPosts
	} = {},
) {
	const wide =
		options.wide ?? (() => window.matchMedia('(min-width: 48rem)').matches)
	const results = createSearchResults({
		limit: OVERLAY_RESULTS,
		search: options.search,
	})
	const state = writable(closed())
	let navigate: ((href: string) => Promise<void>) | null = null
	let answerOnPage: (() => void) | null = null
	let typing: ReturnType<typeof setTimeout> | undefined
	/** The chosen result's Post: a newer answer may move it, or no longer have it. */
	let chosen = ''
	results.subscribe(({ results: found }) =>
		state.update((view) =>
			view.active < 0
				? view
				: {
						...view,
						active: found.findIndex(({ post }) => post.postId === chosen),
					},
		),
	)

	/** Closes at once: Escape, a click outside, or the search page took over. */
	function close() {
		clearTimeout(typing)
		state.update(({ typed, leaving }) => ({ ...closed(typed), leaving }))
	}

	/** Goes to the search page with the typed words, on the chosen Post if any. */
	async function leave(post = '') {
		const { typed, leaving } = get(state)
		if (leaving || !navigate) return
		clearTimeout(typing)
		state.update((view) => ({ ...view, leaving: true }))
		try {
			await navigate(searchHref({ q: typed, post }))
		} finally {
			close()
		}
	}

	return {
		subscribe: state.subscribe,
		results: { subscribe: results.subscribe, retry: results.retry },
		/** Signed in with global search on; the returned function forgets everything. */
		connect(go: (href: string) => Promise<void>): () => void {
			navigate = go
			return () => {
				navigate = null
				clearTimeout(typing)
				results.clear()
				state.set(closed())
			}
		},
		/** The search page is open and answers instead, until the returned function is called. */
		onPage(answer: () => void): () => void {
			answerOnPage = answer
			return () => {
				if (answerOnPage === answer) answerOnPage = null
			}
		},
		/** The shortcut or the navigation's Search. */
		request() {
			if (answerOnPage) return answerOnPage()
			if (!navigate) return
			if (!wide()) return void navigate(SEARCH_PATH)
			if (get(state).open) return
			state.update(({ typed }) => ({ ...closed(typed), open: true }))
			// The earlier words are back: their Posts may have changed since.
			const { typed } = get(state)
			if (get(results).answered?.q === typed) results.retry()
			else results.show({ q: typed })
		},
		close,
		type(text: string) {
			const typed = text.slice(0, MAX_QUERY_LENGTH)
			state.update((view) => ({ ...view, typed, active: -1 }))
			clearTimeout(typing)
			if (!typed.trim()) return results.show({ q: '' })
			typing = setTimeout(() => results.show({ q: typed }), TYPING_PAUSE_MS)
		},
		/** Up and Down; above the first result none is chosen. */
		move(by: 1 | -1) {
			const found = get(results).results
			const active = Math.min(
				found.length - 1,
				Math.max(-1, get(state).active + by),
			)
			chosen = found[active]?.post.postId ?? ''
			state.update((view) => ({ ...view, active }))
		},
		/** Opens the chosen result, or the page with the words when none is chosen. */
		enter() {
			void leave(get(state).active < 0 ? '' : chosen)
		},
		openPost: (postId: string) => void leave(postId),
		openPage: () => void leave(),
	}
}

/** The one overlay, mounted in the root layout. */
export const searchOverlay = createSearchOverlay()

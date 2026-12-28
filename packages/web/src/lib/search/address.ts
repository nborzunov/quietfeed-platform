import { get, writable } from 'svelte/store'
import type { TimelineFeed } from '../api.ts'
import {
	fittingPlace,
	MAX_QUERY_LENGTH,
	searchHref,
	TYPING_PAUSE_MS,
	type SearchPlace,
} from './place.ts'

type Seams = {
	navigate: (href: string, options: { replace: boolean }) => Promise<void>
	/** The browser's Back. */
	back: () => void
	/** A navigation is still loading. */
	isLoading: () => boolean
}

/**
 * The link between the field, the filters and the page's address. The address
 * holds the search. The field runs ahead of it while the reader types, and a
 * change made while a navigation loads waits for it, since a second navigation
 * would cancel the first.
 */
export function createSearchAddress(
	page: () => {
		place: SearchPlace
		feeds: Pick<TimelineFeed, 'rssLink' | 'kind'>[]
	},
	seams: Seams,
) {
	/** The field's words. */
	const typed = writable('')
	let typing: ReturnType<typeof setTimeout> | undefined
	/** The words this page last put in the address; others came with Back or a link. */
	let written: string | null = null
	/** The navigation that is loading. */
	let navigating: symbol | null = null
	/** What the reader changed meanwhile, in order. */
	let waiting: Partial<SearchPlace>[] = []
	/** How many of `waiting` came before Back was pressed; null when it wasn't. */
	let beforeBack: number | null = null
	/** The results last shown on their own: the history entry before the open Post, if any. */
	let behind: string | null = null
	let disposed = false

	/** Puts the field's words and these changes in the address, now or after the navigation. */
	function write(...changes: Partial<SearchPlace>[]) {
		clearTimeout(typing)
		if (navigating) {
			// Without a change, the words alone still have to follow.
			waiting.push(...(changes.length > 0 ? changes : [{}]))
			return
		}
		const { place, feeds } = page()
		written = get(typed)
		const next = changes.reduce<SearchPlace>(
			(earlier, change) => fittingPlace(earlier, change, feeds),
			{ ...place, q: written },
		)
		const href = searchHref(next)
		if (href !== searchHref(place)) void seams.navigate(href, { replace: true })
	}

	/** The navigation ended, so what waited for it can go into the address. */
	function navigated() {
		navigating = null
		beforeBack = null
		const changes = waiting
		waiting = []
		if (changes.length > 0) write(...changes)
	}

	return {
		typed: { subscribe: typed.subscribe },
		/** The reader types or pastes; the search follows after a pause, or at once when cleared. */
		type(text: string) {
			typed.set(text.slice(0, MAX_QUERY_LENGTH))
			clearTimeout(typing)
			if (!text.trim()) return write()
			typing = setTimeout(() => write(), TYPING_PAUSE_MS)
		},
		/** Enter: no need to wait for the pause. */
		submit: () => write(),
		/** A filter or an order. */
		choose: (change: Partial<SearchPlace>) => write(change),
		/** Opens a result: the first adds a history entry, the next ones replace it. */
		openPost(post: string) {
			const { place } = page()
			void seams.navigate(searchHref({ ...place, post }), {
				replace: !!place.post,
			})
		},
		/** Back to the results, without a second history entry for them. */
		closePost() {
			const { place } = page()
			if (!place.post) return
			const shown = searchHref({ ...place, post: '' })
			// The words or filters may have changed beside the Post.
			if (behind === shown) seams.back()
			else void seams.navigate(shown, { replace: true })
		},
		/**
		 * A navigation started; it ends when `navigated` is called, or `done` fails
		 * with no newer one loading (the router doesn't report those).
		 */
		leaving(done: Promise<void>) {
			const mine = Symbol()
			navigating = mine
			void done.catch(() => {
				if (navigating === mine && !disposed && !seams.isLoading()) navigated()
			})
		},
		/** The browser's Back or Forward was pressed; the router may not report it. */
		wentBack() {
			beforeBack = waiting.length
		},
		/** The page is at a new address: the field follows it. */
		arrived() {
			const { place } = page()
			if (place.q !== written) {
				clearTimeout(typing)
				written = place.q
				typed.set(place.q)
				// What was chosen before Back belongs to the search it left.
				if (beforeBack !== null) waiting = waiting.slice(beforeBack)
			}
			if (!place.post) behind = searchHref(place)
		},
		navigated,
		dispose() {
			disposed = true
			clearTimeout(typing)
		},
	}
}

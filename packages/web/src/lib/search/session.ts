import { get, writable } from 'svelte/store'
import * as api from '../api.ts'
import type { Account, OpenedPost, TimelineFeed } from '../api.ts'
import { notificationFeed } from '../notifications/feed.ts'
import { createOnboarding } from '../onboarding/state.ts'
import type { Realtime } from '../realtime/state.ts'
import { resolveRouteKey, type KindFilter } from '../reader/href.ts'
import { createReaderLive } from '../reader/live.ts'
import { createPlaybackSession, keepsPlayback } from '../reader/playback.ts'
import { isArticle } from '../reader/post-list.ts'
import { createReaderState } from '../reader/state.ts'
import { sourceKind } from '../reader/text.ts'
import { unreadTotal } from '../reader/unread.ts'
import { toasts } from '../toasts/toasts.ts'
import { MAX_QUERY_LENGTH, searchHref, type SearchPlace } from './place.ts'
import {
	createSearchResults,
	type SearchQuery,
	type SearchResults,
} from './results.ts'

/** The search waits for a pause in typing. */
export const TYPING_PAUSE_MS = 250
/** Results per page of the search page. */
const PAGE_SIZE = 50

/** What the search page shows for the current address. */
export type SearchPage = {
	account: Account
	/** The address, with a Source the reader follows (`followedPlace`). */
	place: SearchPlace
	feeds: TimelineFeed[]
	openedPost: OpenedPost | null
}

type Seams = {
	navigate: (href: string, options: { replace: boolean }) => Promise<void>
	/** The browser's Back. */
	back: () => void
	/** Loads the page's data again. */
	reloadPage: () => Promise<void>
	realtime?: Pick<Realtime, 'on' | 'onRefetch'>
}

/** The address with its Source as a link; one the reader doesn't follow means every Source. */
export function followedPlace(
	place: SearchPlace,
	feeds: Pick<TimelineFeed, 'rssLink'>[],
): SearchPlace {
	const links = feeds.map((feed) => feed.rssLink)
	const source = resolveRouteKey(place.source, links)
	return { ...place, source: source && links.includes(source) ? source : '' }
}

/** What the address asks the API; defaults are left out. */
export function placeQuery(place: SearchPlace): SearchQuery {
	return {
		q: place.q,
		...(place.kind !== 'all' ? { kind: place.kind } : {}),
		...(place.source ? { source: place.source } : {}),
		...(place.sort !== 'best' ? { order: place.sort } : {}),
	}
}

/**
 * The open search page: its results, the Post beside them and the rules
 * between them. The address holds the search, so the page only reports each
 * arrival (`arrived`), renders the stores and passes the reader's actions on.
 */
export function createSearchSession(page: () => SearchPage, seams: Seams) {
	const results = createSearchResults({ limit: PAGE_SIZE })
	/** The field's words, ahead of the address while the reader types. */
	const typed = writable('')
	let typing: ReturnType<typeof setTimeout> | undefined
	/** The words this page last put in the address; others came with Back or a link. */
	let written: string | null = null
	let account = ''
	let disposed = false

	/** The results take over what the live stream said, so a newer change can replace it. */
	function settle() {
		for (const [postId, state] of Object.entries(get(live).userPosts))
			results.patch(postId, {
				...(state.read !== undefined ? { read: state.read } : {}),
				...(state.favoriteAt !== undefined
					? { favoriteAt: state.favoriteAt ?? undefined }
					: {}),
				...(state.laterAt !== undefined
					? { laterAt: state.laterAt ?? undefined }
					: {}),
			})
		live.loaded()
	}
	/** A change made here: newer than anything the stream said. */
	function changed(...change: Parameters<SearchResults['patch']>) {
		settle()
		results.patch(...change)
	}

	const reader = createReaderState(
		() => {
			const { account, place, feeds } = page()
			return { account, feeds, ...place }
		},
		{
			navigate: (href) => seams.navigate(href, { replace: false }),
			reload: async () => {
				await seams.reloadPage()
				settle()
				void unreadTotal.refresh()
			},
			onUserPost: (postId, change) => {
				changed(postId, change)
				if ('read' in change && opened?.postId === postId) opened.touched = true
			},
		},
	)
	const playback = createPlaybackSession({
		onSaved: (postId, { finished, playback: position }) => {
			changed(postId, {
				playback: position,
				...(finished ? { read: true } : {}),
			})
			if (finished) void unreadTotal.refresh()
		},
	})
	const live = createReaderLive({
		context: () => ({
			account: page().account,
			// No list of its own to poll or to offer new Posts for.
			source: 'search',
			items: get(results).results.map(({ post }) => post),
			feeds: page().feeds,
			kind: 'all',
			request: () => null,
		}),
		realtime: seams.realtime,
		// Mark all as read elsewhere: only the server knows which Posts it reached.
		onBulkRead: () => results.retry(),
	})
	const onboarding = createOnboarding()

	/** The open Post as it was opened, for the read rule on leaving it. */
	let opened: {
		postId: string
		article: boolean
		wasUnread: boolean
		/** The reader set its read state by hand: leaving it changes nothing. */
		touched: boolean
	} | null = null
	/** The Post open now or last, new each time one opens or closes: its row is the one to return to. */
	const focusPost = writable<{ postId: string } | null>(null)
	/** The results are the history entry before the open Post, so Back closes it. */
	let resultsBehind = false
	/** An arrival came before this one, and showed only results. */
	let resultsShown = false

	/** An article becomes read when the reader leaves it, and stays listed. */
	async function readOnLeave(left: NonNullable<typeof opened>) {
		if (!left.article || !left.wasUnread || left.touched) return
		const known =
			get(live).userPosts[left.postId]?.read ??
			get(results).results.find(({ post }) => post.postId === left.postId)?.post
				.read
		if (known) return
		try {
			const { read } = await api.setPostRead(
				page().account.id,
				left.postId,
				true,
			)
			if (disposed) return
			changed(left.postId, { read })
			void unreadTotal.refresh()
		} catch (error) {
			if (!disposed) toasts.error(api.errorMessage(error))
		}
	}

	function followOpenedPost() {
		const { account, openedPost, place } = page()
		const next = place.post ? openedPost : null
		if (next?.postId === opened?.postId) return
		const left = opened
		opened = next && {
			postId: next.postId,
			article: isArticle(next.kind),
			wasUnread: !next.read,
			touched: false,
		}
		focusPost.set({ postId: next?.postId ?? left!.postId })
		if (left) void readOnLeave(left)
		if (next && keepsPlayback(next.kind)) playback.open(next.postId, account.id)
		else playback.leave()
		if (!next) return
		onboarding.open(account.id)
		onboarding.openedPost(next.rssLink)
		void notificationFeed.openedPost(next.postId)
	}

	/** Puts the typed words, and any other change, in the address. */
	function write(change: Partial<SearchPlace> = {}) {
		clearTimeout(typing)
		typing = undefined
		const { place } = page()
		written = get(typed)
		const href = searchHref({ ...place, q: written, ...change })
		if (href !== searchHref(place)) void seams.navigate(href, { replace: true })
	}

	return {
		results: {
			subscribe: results.subscribe,
			retry: results.retry,
			loadMore: results.loadMore,
		},
		typed: { subscribe: typed.subscribe },
		focusPost: { subscribe: focusPost.subscribe },
		reader,
		live: { subscribe: live.subscribe },
		playback: {
			attach: playback.attach,
			report: playback.report,
			resumeAt: playback.resumeAt,
			flush: playback.flush,
			shortcuts: playback.shortcuts,
		},
		/** The reader types or pastes; the search follows after a pause, or at once when cleared. */
		type(text: string) {
			typed.set(text.slice(0, MAX_QUERY_LENGTH))
			clearTimeout(typing)
			if (!text.trim()) return write()
			typing = setTimeout(write, TYPING_PAUSE_MS)
		},
		/** Enter: no need to wait for the pause. */
		submit: () => write(),
		/** A Kind tab; a Source of another Kind would leave nothing to find. */
		setKind(kind: KindFilter) {
			const { place, feeds } = page()
			const feed = feeds.find((entry) => entry.rssLink === place.source)
			const fits = kind === 'all' || (feed && sourceKind(feed.kind) === kind)
			write({ kind, ...(fits ? {} : { source: '' }) })
		},
		setSource: (source: string) => write({ source }),
		setSort: (sort: SearchPlace['sort']) => write({ sort }),
		clearFilters: () => write({ kind: 'all', source: '' }),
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
			if (resultsBehind) seams.back()
			else
				void seams.navigate(searchHref({ ...place, post: '' }), {
					replace: true,
				})
		},
		/** Signed in: keeps results live until the returned function is called. */
		connect: () => live.start(),
		/** A navigation to the page, or within it, finished. */
		arrived() {
			const { account: reader, place } = page()
			// Another tab signed in as someone else: none of these results are theirs.
			if (account && account !== reader.id) results.clear()
			account = reader.id
			if (place.q !== written) {
				clearTimeout(typing)
				written = place.q
				typed.set(place.q)
			}
			resultsBehind = !!place.post && (resultsBehind || resultsShown)
			resultsShown = !place.post
			results.show(placeQuery(place))
			followOpenedPost()
		},
		/** The page closed: the open video's position is saved, later answers are dropped. */
		dispose() {
			disposed = true
			clearTimeout(typing)
			playback.leave()
			reader.dispose()
			results.clear()
		},
	}
}

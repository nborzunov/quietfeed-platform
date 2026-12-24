import { get, writable } from 'svelte/store'
import * as api from '../api.ts'
import type { Account, OpenedPost, PostSummary, TimelineFeed } from '../api.ts'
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
import {
	MAX_QUERY_LENGTH,
	searchHref,
	TYPING_PAUSE_MS,
	type SearchPlace,
} from './place.ts'
import { createSearchResults, type SearchQuery } from './results.ts'

/** Results per page of the search page. */
const PAGE_SIZE = 50

/** A Post's state for this reader, as far as it changed. */
type PostChange = Partial<
	Pick<PostSummary, 'read' | 'favoriteAt' | 'laterAt' | 'playback'>
>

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
	/** A navigation is loading: another one now would cancel it. */
	let navigating = false
	/** The pause after typing ended meanwhile, so the words still have to go into the address. */
	let wordsWait = false
	/** The words this page last put in the address; others came with Back or a link. */
	let written: string | null = null
	let account = ''
	let disposed = false

	/** What changed on the open Post since it loaded; it may not be among the results. */
	const openChange = writable<PostChange>({})
	function keep(postId: string, change: PostChange) {
		results.patch(postId, change)
		if (postId === opened?.postId)
			openChange.update((earlier) => ({ ...earlier, ...change }))
	}
	/** The page takes over what the live stream said, so a newer change can replace it. */
	function settle() {
		for (const [postId, state] of Object.entries(get(live).userPosts))
			keep(postId, {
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
	function changed(postId: string, change: PostChange) {
		settle()
		keep(postId, change)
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
				// The open Post is as fresh as the page; one that failed to load is not left.
				if (page().openedPost) {
					openChange.set({})
					followOpenedPost()
				}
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
		onBulkRead: (rssLinks) => {
			const { results: shown, loading } = get(results)
			if (loading || shown.some(({ post }) => rssLinks.includes(post.rssLink)))
				void results.refresh()
		},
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
	/** The results last shown on their own: the history entry before the open Post, if any. */
	let behind: string | null = null

	/** An article becomes read when the reader leaves it, and stays listed. */
	async function readOnLeave(left: NonNullable<typeof opened>) {
		const { read: since } = get(openChange)
		openChange.set({})
		if (!left.article || !left.wasUnread || left.touched) return
		const known =
			get(live).userPosts[left.postId]?.read ??
			since ??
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

	/** Another tab signed in as someone else: nothing here is theirs. */
	function followAccount() {
		const { account: reader } = page()
		const changed = account !== '' && account !== reader.id
		account = reader.id
		if (!changed) return false
		results.clear()
		opened = null
		openChange.set({})
		playback.leave()
		return true
	}

	/** Puts the typed words, and any other change, in the address. */
	function write(change: Partial<SearchPlace> = {}) {
		clearTimeout(typing)
		typing = undefined
		wordsWait = false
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
		openChange: { subscribe: openChange.subscribe },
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
			typing = setTimeout(() => {
				if (navigating) wordsWait = true
				else write()
			}, TYPING_PAUSE_MS)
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
			const shown = searchHref({ ...place, post: '' })
			// The words or filters may have changed beside the Post.
			if (behind === shown) seams.back()
			else void seams.navigate(shown, { replace: true })
		},
		/** Signed in: keeps results live until the returned function is called. */
		connect: () => live.start(),
		/** A navigation started; `arrived` ends it. */
		leaving() {
			navigating = true
		},
		/** The page's data loaded again, maybe without a navigation. */
		received() {
			if (!followAccount()) return
			results.show(placeQuery(page().place))
			followOpenedPost()
		},
		/** A navigation to the page, or within it, finished. */
		arrived() {
			const { place } = page()
			navigating = false
			followAccount()
			if (place.q !== written) {
				clearTimeout(typing)
				written = place.q
				typed.set(place.q)
				wordsWait = false
			}
			if (!place.post) behind = searchHref(place)
			results.show(placeQuery(place))
			followOpenedPost()
			if (wordsWait) write()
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

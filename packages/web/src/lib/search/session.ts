import { get, writable } from 'svelte/store'
import * as api from '../api.ts'
import type { Account, OpenedPost, PostSummary, TimelineFeed } from '../api.ts'
import { notificationFeed } from '../notifications/feed.ts'
import { createOnboarding } from '../onboarding/state.ts'
import type { Realtime } from '../realtime/state.ts'
import { resolveRouteKey, type KindFilter } from '../reader/href.ts'
import { createReaderLive } from '../reader/live.ts'
import { createPlaybackSession, keepsPlayback } from '../reader/playback.ts'
import { readsOnLeaving, type LeftPost } from '../reader/post-list.ts'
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

/** What changed on one open Post since the page loaded it. */
type OpenChange = { postId: string; change: PostChange }

/** The open Post with what changed on it; a change to an earlier one is not its. */
export function withOpenChange(
	openedPost: OpenedPost | null,
	{ postId, change }: OpenChange,
): OpenedPost | null {
	return openedPost?.postId === postId
		? { ...openedPost, ...change }
		: openedPost
}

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
	/** A navigation is still loading. */
	isLoading: () => boolean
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
	const results = createSearchResults({
		limit: PAGE_SIZE,
		unreadAmong: (postIds) => api.unreadAmong(visit.account, postIds),
	})
	/** The field's words, ahead of the address while the reader types. */
	const typed = writable('')
	let typing: ReturnType<typeof setTimeout> | undefined
	/** The navigation that is loading: another one now would cancel it. */
	let navigating: symbol | null = null
	/** What the reader changed meanwhile, to go into the address after it. */
	let waiting: Partial<SearchPlace> | null = null
	/** The part of `waiting` chosen since Back was pressed, while it loads. */
	let sinceBack: Partial<SearchPlace> | null = null
	/** The words this page last put in the address; others came with Back or a link. */
	let written: string | null = null
	let disposed = false

	/**
	 * Everything that belongs to the reader who is signed in. Another account
	 * gets a new one, so an answer that kept the old one is known to be late.
	 */
	const visitOf = (account: string) => ({
		account,
		/** The open Post as it was opened, for the read rule on leaving it. */
		opened: null as LeftPost | null,
		/** What changed on the open Post during each running reload, which may have read it before that. */
		reloads: new Set<OpenChange>(),
		/** Counts the open Post's read states, so an older answer never replaces a newer one. */
		openReads: 0,
	})
	let visit = visitOf('')
	/** The open Post may not be among the results, so they can't hold its state. */
	const openChange = writable<OpenChange>({ postId: '', change: {} })
	function keep(postId: string, change: PostChange) {
		results.patch(postId, change)
		if (postId === visit.opened?.postId) {
			openChange.update((earlier) => ({
				postId,
				change: {
					...(earlier.postId === postId ? earlier.change : {}),
					...change,
				},
			}))
			if ('read' in change) visit.openReads += 1
			for (const reload of visit.reloads)
				if (reload.postId === postId) Object.assign(reload.change, change)
		}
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
				settle()
				const { reloads, opened } = visit
				const mine: OpenChange = { postId: opened?.postId ?? '', change: {} }
				reloads.add(mine)
				try {
					await seams.reloadPage()
				} finally {
					settle()
					reloads.delete(mine)
				}
				// The open Post is as fresh as the page; one that failed to load is not left.
				const { openedPost } = page()
				if (openedPost) {
					// Another Post may have opened meanwhile, with data of its own.
					if (reloads === visit.reloads && openedPost.postId === mine.postId)
						openChange.set(mine)
					followOpenedPost()
				}
				void unreadTotal.refresh()
			},
			onUserPost: (postId, change) => {
				changed(postId, change)
				const { opened } = visit
				if ('read' in change && opened?.postId === postId) opened.touched = true
			},
		},
	)
	const playback = createPlaybackSession({
		onSaved: (postId, { finished, playback: position }, userId) => {
			if (userId !== visit.account) return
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
			void rereadOpenPost(rssLinks)
			const { results: shown, loading } = get(results)
			if (loading || shown.some(({ post }) => rssLinks.includes(post.rssLink)))
				void results.refresh()
		},
	})
	const onboarding = createOnboarding()

	/** The Post open now or last, new each time one opens or closes: its row is the one to return to. */
	const focusPost = writable<{ postId: string } | null>(null)
	/** The results last shown on their own: the history entry before the open Post, if any. */
	let behind: string | null = null

	/** An article becomes read when the reader leaves it, and stays listed. */
	async function readOnLeave(left: LeftPost, since: boolean | undefined) {
		const known =
			get(live).userPosts[left.postId]?.read ??
			since ??
			get(results).results.find(({ post }) => post.postId === left.postId)?.post
				.read
		if (!readsOnLeaving(left, known)) return
		const mine = visit
		try {
			const { read } = await api.setPostRead(mine.account, left.postId, true)
			if (disposed || mine !== visit) return
			changed(left.postId, { read })
			void unreadTotal.refresh()
		} catch (error) {
			if (!disposed && mine === visit) toasts.error(api.errorMessage(error))
		}
	}

	/** Mark all as read elsewhere may have reached the open Post. */
	async function rereadOpenPost(rssLinks: string[]) {
		const { openedPost } = page()
		const mine = visit
		if (!openedPost || openedPost.postId !== mine.opened?.postId) return
		if (!rssLinks.includes(openedPost.rssLink)) return
		const { postId } = openedPost
		const asked = ++mine.openReads
		// Without an answer it keeps the state it shows.
		const fresh = await api.getPost(mine.account, postId).catch(() => null)
		if (disposed || !fresh || mine !== visit || asked !== mine.openReads) return
		if (mine.opened?.postId === postId) keep(postId, { read: fresh.read })
	}

	function followOpenedPost() {
		const { account, openedPost, place } = page()
		const next = place.post ? openedPost : null
		const left = visit.opened
		if (next?.postId === left?.postId) return
		visit.opened = next && {
			postId: next.postId,
			kind: next.kind,
			wasUnread: !next.read,
			touched: false,
		}
		focusPost.set({ postId: next?.postId ?? left!.postId })
		const { postId, change } = get(openChange)
		if (left)
			void readOnLeave(left, postId === left.postId ? change.read : undefined)
		openChange.set({ postId: '', change: {} })
		if (next && keepsPlayback(next.kind)) playback.open(next.postId, account.id)
		else playback.leave()
		if (!next) return
		onboarding.open(account.id)
		onboarding.openedPost(next.rssLink)
		void notificationFeed.openedPost(next.postId)
	}

	/** Another tab signed in as someone else: nothing here is theirs. */
	function followAccount() {
		const { account } = page()
		if (account.id === visit.account) return false
		const isFirst = visit.account === ''
		visit = visitOf(account.id)
		if (isFirst) return false
		results.clear()
		openChange.set({ postId: '', change: {} })
		live.loaded()
		playback.leave()
		return true
	}

	/** A Source of another Kind would find nothing: the reader's latest choice wins. */
	function fitting(
		place: SearchPlace,
		change: Partial<SearchPlace>,
	): SearchPlace {
		const next = { ...place, ...change }
		if (next.kind === 'all' || !next.source) return next
		const feed = page().feeds.find(({ rssLink }) => rssLink === next.source)
		if (feed && sourceKind(feed.kind) === next.kind) return next
		return change.source && !change.kind
			? { ...next, kind: 'all' }
			: { ...next, source: '' }
	}

	/** Two choices made while waiting may not fit each other: the later one is kept. */
	function joined(
		earlier: Partial<SearchPlace> | null,
		change: Partial<SearchPlace>,
	): Partial<SearchPlace> {
		const next = { ...earlier, ...change }
		if (change.source && next.kind)
			next.kind = fitting({ ...page().place, ...next }, change).kind
		return next
	}

	/** Puts the typed words, and any other change, in the address. */
	function write(change: Partial<SearchPlace> = {}) {
		clearTimeout(typing)
		typing = undefined
		if (navigating) {
			waiting = joined(waiting, change)
			if (sinceBack) sinceBack = joined(sinceBack, change)
			return
		}
		const { place } = page()
		written = get(typed)
		const href = searchHref(fitting(place, { q: written, ...change }))
		if (href !== searchHref(place)) void seams.navigate(href, { replace: true })
	}
	/** The navigation ended, so what waited for it can go into the address. */
	function navigated() {
		navigating = null
		sinceBack = null
		if (!waiting) return
		const change = waiting
		waiting = null
		write(change)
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
			typing = setTimeout(write, TYPING_PAUSE_MS)
		},
		/** Enter: no need to wait for the pause. */
		submit: () => write(),
		/** A Kind tab; a Source of another Kind would leave nothing to find. */
		setKind(kind: KindFilter) {
			write({ kind })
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
		/**
		 * A navigation started; it ends when `arrived` is called, or `done` fails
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
			sinceBack = {}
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
			followAccount()
			if (place.q !== written) {
				clearTimeout(typing)
				written = place.q
				typed.set(place.q)
				// What was chosen before Back belongs to the search it left.
				if (sinceBack) waiting = sinceBack
			}
			if (!place.post) behind = searchHref(place)
			results.show(placeQuery(place))
			followOpenedPost()
			navigated()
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

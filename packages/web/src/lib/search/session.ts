import { derived, get, writable } from 'svelte/store'
import * as api from '../api.ts'
import type { Account, OpenedPost, TimelineFeed } from '../api.ts'
import { notificationFeed } from '../notifications/feed.ts'
import { createOnboarding } from '../onboarding/state.ts'
import type { Realtime } from '../realtime/state.ts'
import { resolveRouteKey, type KindFilter } from '../reader/href.ts'
import { createReaderLive } from '../reader/live.ts'
import { createFullArticle } from '../reader/full-article.ts'
import { createPlaybackSession, keepsPlayback } from '../reader/playback.ts'
import { readsOnLeaving, type LeftPost } from '../reader/post-list.ts'
import { createReaderState } from '../reader/state.ts'
import { unreadTotal } from '../reader/unread.ts'
import { toasts } from '../toasts/toasts.ts'
import { createSearchAddress } from './address.ts'
import type { SearchPlace } from './place.ts'
import {
	createPostChanges,
	withChange,
	type PostChange,
} from './post-changes.ts'
import { createSearchResults, type SearchQuery } from './results.ts'

/** Results per page of the search page. */
const PAGE_SIZE = 50

/** What changed on one open Post since the page loaded it. */
type OpenChange = { postId: string; change: PostChange }

/** The open Post with what changed on it; a change to an earlier one is not its. */
export function withOpenChange(
	openedPost: OpenedPost | null,
	{ postId, change }: OpenChange,
): OpenedPost | null {
	return openedPost?.postId === postId
		? withChange(openedPost, change)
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
	/** Every read, Favorite, Later and position change, whichever part shows the Post. */
	const changes = createPostChanges()
	const results = createSearchResults({
		limit: PAGE_SIZE,
		unreadAmong: (postIds) => api.unreadAmong(visit.account, postIds),
		changes,
	})
	const address = createSearchAddress(page, seams)
	let disposed = false

	/**
	 * Everything that belongs to the reader who is signed in. Another account
	 * gets a new one, so an answer that kept the old one is known to be late.
	 */
	const visitOf = (account: string) => ({
		account,
		/** The open Post as it was opened, for the read rule on leaving it. */
		opened: null as LeftPost | null,
		/** Counts questions about the open Post's read state: only the last one's answer counts. */
		openReads: 0,
	})
	let visit = visitOf('')
	/** When the navigation that is loading, or the last one, started. */
	let leftAt = 0
	/** The open Post, which may not be among the results, and when its data was asked for. */
	const openData = writable({ postId: '', askedAt: 0 })
	const openChange = derived(
		[openData, changes],
		([{ postId, askedAt }]): OpenChange => ({
			postId,
			change: changes.since(askedAt, postId),
		}),
	)

	const reader = createReaderState(
		() => {
			const { account, place, feeds } = page()
			return { account, feeds, ...place }
		},
		{
			navigate: (href) => seams.navigate(href, { replace: false }),
			reload: async () => {
				const mine = visit
				const postId = visit.opened?.postId
				const askedAt = changes.now()
				await seams.reloadPage()
				// The open Post is as fresh as the page; one that failed to load is not left.
				const { openedPost } = page()
				if (openedPost) {
					// Another Post may have opened meanwhile, with data of its own.
					if (mine === visit && openedPost.postId === postId)
						openData.set({ postId, askedAt })
					followOpenedPost(askedAt)
				}
				void unreadTotal.refresh()
			},
			onUserPost: (postId, change) => {
				results.patch(postId, change)
				const { opened } = visit
				if ('read' in change && opened?.postId === postId) opened.touched = true
			},
		},
	)
	const fullArticle = createFullArticle()
	const playback = createPlaybackSession({
		onSaved: (postId, { finished, playback: position }, userId) => {
			if (userId !== visit.account) return
			results.patch(postId, {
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
	/** What the live stream says of a Post is recorded at once, so the latest change wins. */
	const stopRecording = live.subscribe(({ userPosts }) => {
		const told = Object.entries(userPosts)
		for (const [postId, { read, favoriteAt, laterAt }] of told)
			results.patch(postId, {
				...(read !== undefined ? { read } : {}),
				...(favoriteAt !== undefined
					? { favoriteAt: favoriteAt ?? undefined }
					: {}),
				...(laterAt !== undefined ? { laterAt: laterAt ?? undefined } : {}),
			})
		if (told.length > 0) live.loaded()
	})
	const onboarding = createOnboarding()

	/** The Post open now or last, new each time one opens or closes: its row is the one to return to. */
	const focusPost = writable<{ postId: string } | null>(null)

	/** An article becomes read when the reader leaves it, and stays listed. */
	async function readOnLeave(left: LeftPost, since: boolean | undefined) {
		const known =
			since ??
			get(results).results.find(({ post }) => post.postId === left.postId)?.post
				.read
		if (!readsOnLeaving(left, known)) return
		const mine = visit
		try {
			const { read } = await api.setPostRead(mine.account, left.postId, true)
			if (disposed || mine !== visit) return
			results.patch(left.postId, { read })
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
		const question = ++mine.openReads
		const askedAt = changes.now()
		// Without an answer it keeps the state it shows.
		const fresh = await api.getPost(mine.account, postId).catch(() => null)
		if (disposed || !fresh || mine !== visit) return
		if (question !== mine.openReads || mine.opened?.postId !== postId) return
		if ('read' in changes.since(askedAt, postId)) return
		results.patch(postId, { read: fresh.read })
	}

	function followOpenedPost(askedAt = leftAt) {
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
		if (left) void readOnLeave(left, get(openChange).change.read)
		openData.set({ postId: next?.postId ?? '', askedAt })
		if (next && keepsPlayback(next.kind)) playback.open(next.postId, account.id)
		else playback.leave()
		if (next) fullArticle.open(next, account.id)
		else fullArticle.leave()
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
		changes.forget()
		openData.set({ postId: '', askedAt: changes.now() })
		live.loaded()
		playback.leave()
		fullArticle.leave()
		return true
	}

	return {
		results: {
			subscribe: results.subscribe,
			retry: results.retry,
			loadMore: results.loadMore,
		},
		typed: address.typed,
		focusPost: { subscribe: focusPost.subscribe },
		openChange: { subscribe: openChange.subscribe },
		reader,
		/** Its Post changes are already in `results` and `openChange`. */
		live: { subscribe: live.subscribe },
		fullArticle: { subscribe: fullArticle.subscribe },
		playback: {
			attach: playback.attach,
			whenOpened: playback.whenOpened,
			report: playback.report,
			resumeAt: playback.resumeAt,
			flush: playback.flush,
			shortcuts: playback.shortcuts,
		},
		type: address.type,
		submit: address.submit,
		/** A Kind tab; a Source of another Kind would leave nothing to find. */
		setKind: (kind: KindFilter) => address.choose({ kind }),
		setSource: (source: string) => address.choose({ source }),
		setSort: (sort: SearchPlace['sort']) => address.choose({ sort }),
		clearFilters: () => address.choose({ kind: 'all', source: '' }),
		openPost: address.openPost,
		closePost: address.closePost,
		/** Signed in: keeps results live until the returned function is called. */
		connect: () => live.start(),
		/** A navigation started; `done` fails when it doesn't arrive. */
		leaving(done: Promise<void>) {
			leftAt = changes.now()
			address.leaving(done)
		},
		/** The browser's Back or Forward was pressed. */
		wentBack: address.wentBack,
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
			address.arrived()
			results.show(placeQuery(place))
			followOpenedPost()
			address.navigated()
		},
		/** The page closed: the open video's position is saved, later answers are dropped. */
		dispose() {
			disposed = true
			address.dispose()
			stopRecording()
			playback.leave()
			fullArticle.leave()
			reader.dispose()
			results.clear()
		},
	}
}

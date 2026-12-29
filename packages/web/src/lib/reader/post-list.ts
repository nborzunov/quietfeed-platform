import { writable } from 'svelte/store'
import * as api from '../api.ts'
import { toasts } from '../toasts/toasts.ts'
import type {
	PartialHistory,
	PostListOrder,
	PostListQuery,
	PostSummary,
	SourceKind,
	TimelineFeed,
} from '../api.ts'
import type { Filters } from './filters.ts'
import { rememberPostKeys, topicIdOf, type KindFilter } from './href.ts'
import { sourceKind, sourceTitle } from './text.ts'

/** The view key of New posts: unread Posts from every active Subscription. */
export const NEW_POSTS = ''
/** How long the Undo toast of Mark all as read stays, unless it has hover or focus. */
export const UNDO_MS = 8000
type Counts = Pick<PostListState, 'count' | 'listCount'>

/** A reader's own state on a Post row, which `patch` changes in place. */
type PersonalField = 'read' | 'favoriteAt' | 'laterAt' | 'playback'

/** Most pages `relist` reads again when a load of older Posts ends. */
const RELIST_PAGES = 20
/** Search waits for a pause in typing before it asks the server. */
const SEARCH_DELAY_MS = 250

const isCollection = (view: string) => view === 'favorite' || view === 'later'
/**
 * New posts holds unread Posts only: a read Post leaves it. A Topic shows read
 * Posts too, like a Subscription (owner, 2026-12-08).
 */
const holdsUnread = (view: string) => view === NEW_POSTS

/** The server list a view shows, narrowed by its filters (the Kind tab narrows New posts). */
export function listQuery(
	view: string,
	filters: Filters,
	kindTab: KindFilter,
): PostListQuery {
	const search = filters.search.trim()
	const searched = search ? { search } : {}
	if (isCollection(view)) {
		const kind =
			filters.kind !== 'all' ? (filters.kind as SourceKind) : undefined
		return {
			list: view as 'favorite' | 'later',
			...(kind ? { kind } : {}),
			...searched,
			...(filters.source ? { source: filters.source } : {}),
			...(view === 'later' && filters.length ? { length: filters.length } : {}),
			...(view === 'later' && filters.progress
				? { progress: filters.progress }
				: {}),
		}
	}
	const favorites = filters.favorites ? { favorites: true } : {}
	if (view === NEW_POSTS)
		return {
			list: 'new',
			...(kindTab !== 'all' ? { kind: kindTab } : {}),
			...searched,
			...favorites,
		}
	const topicId = topicIdOf(view)
	const muted = filters.showMuted ? { muted: true } : {}
	if (topicId)
		return {
			list: 'topic',
			topicId,
			...(kindTab !== 'all' ? { kind: kindTab } : {}),
			...searched,
			...favorites,
			...muted,
			...(filters.unread ? { unread: true } : {}),
		}
	return {
		list: 'subscription',
		rssLink: view,
		...searched,
		...favorites,
		...muted,
		...(filters.unread ? { unread: true } : {}),
	}
}

/** The server order of a saved sort choice; a choice another view owns falls back to its default. */
export function listOrder(view: string, sort: string): PostListOrder {
	if (sort === 'publication-asc') return 'oldest'
	if (view === 'favorite') {
		if (sort === 'favorite') return 'favorited-newest'
		if (sort === 'favorite-asc') return 'favorited-oldest'
	}
	if (view === 'later') {
		if (sort === 'newest') return 'added-newest'
		if (sort === 'oldest') return 'added-oldest'
	}
	return 'newest'
}

/** Articles (the Posts Kind) become read when the reader closes them. */
export function isArticle(kind: SourceKind | undefined): boolean {
	return (kind ?? 'posts') === 'posts'
}

/** An open Post, as the rule on leaving it needs it. */
export type LeftPost = {
	postId: string
	kind: PostSummary['kind']
	wasUnread: boolean
	/** The reader set its read state by hand: leaving it changes nothing. */
	touched: boolean
}

/** An article becomes read when the reader leaves it; `read`: it is by now. */
export function readsOnLeaving(
	{ kind, wasUnread, touched }: LeftPost,
	read: boolean | undefined,
): boolean {
	return isArticle(kind) && wasUnread && !touched && !read
}

export type PostListState = {
	/** The shown view, or null before the first `show`. */
	view: string | null
	items: PostSummary[]
	nextCursor: string | null
	/** Where the list ends so far; it continues from here when older Posts arrive. */
	endCursor: string | null
	/** Pages of older Posts that arrived while the list was shown; each lets the end row ask again. */
	olderPages: number
	/** When the first page loaded; Mark all as read covers Posts found before it. */
	foundBefore: string | null
	/** Posts in the list with its filters (first page, kept current locally). */
	count: number
	/** Posts in the list without its filters. */
	listCount: number
	loading: boolean
	loadingMore: boolean
	error: string | null
	moreError: string | null
	/** The row selected after the reader leaves a Post: the next unread one in New posts. */
	focusPostId: string
	/**
	 * The selected row is the one after the Post the reader left (it departed
	 * New posts), not that Post itself: the next-Post shortcut opens it.
	 */
	focusIsNext: boolean
	markingAll: boolean
	/** The last Mark all as read, until Undo, dismissal or its time runs out. */
	undo: { batchId: string; count: number; paused: boolean } | null
	message: string
}

type Timers = {
	now: () => number
	setTimeout: (run: () => void, ms: number) => unknown
	clearTimeout: (handle: never) => void
}

type Effects = {
	listPosts: typeof api.listPosts
	markListRead: typeof api.markListRead
	markPostsUnread: typeof api.markPostsUnread
	setRead: typeof api.setPostRead
	reachListEnd: typeof api.reachListEnd
	/** Read state changed on the server: refresh counts that depend on it. */
	onChanged: () => void
	timers: Timers
}

const browserTimers: Timers = {
	now: () => Date.now(),
	setTimeout: (run, ms) => setTimeout(run, ms),
	clearTimeout: (handle) => clearTimeout(handle),
}

const emptyState = (): PostListState => ({
	view: null,
	items: [],
	nextCursor: null,
	endCursor: null,
	olderPages: 0,
	foundBefore: null,
	count: 0,
	listCount: 0,
	loading: false,
	loadingMore: false,
	error: null,
	moreError: null,
	focusPostId: '',
	focusIsNext: false,
	markingAll: false,
	undo: null,
	message: '',
})

type Shown = {
	userId: string
	view: string
	query: PostListQuery
	order: PostListOrder
	key: string
}

/**
 * Owns the open Post list: its pages, New posts' leave rules and Mark all as
 * read with Undo. Views render the state and call these actions.
 */
export function createPostList(effects: Partial<Effects> = {}) {
	const deps: Effects = {
		listPosts: api.listPosts,
		markListRead: api.markListRead,
		markPostsUnread: api.markPostsUnread,
		setRead: api.setPostRead,
		reachListEnd: api.reachListEnd,
		onChanged: () => {},
		timers: browserTimers,
		...effects,
	}
	const state = writable(emptyState())
	let current = emptyState()
	state.subscribe((value) => {
		current = value
	})
	const update = (patch: Partial<PostListState>) =>
		state.update((value) => ({ ...value, ...patch }))
	/** A write failed: the toast says so (DESIGN.md → Toasts); `message` keeps it for the state's readers. */
	const fail = (error: unknown) => {
		const message = api.errorMessage(error)
		update({ message })
		toasts.error(message)
	}

	let shown: Shown | null = null
	let revision = 0
	let searchTimer: unknown
	/** Settles a `show` waiting on the search delay when a newer one replaces it. */
	let searchDone: (() => void) | undefined
	let opened: LeftPost | null = null
	let undoTimer: unknown
	let undoLeft = 0
	let undoStarted = 0
	let disposed = false
	/** Older Posts that arrived are being listed. */
	let catchingUp = false
	/** While `relist` runs: the fields the reader changed per Post. */
	let changedDuringRelist: Map<string, Set<PersonalField>> | null = null
	/** Older Posts arrived while a request was in flight; `finished`: their load ended. */
	let pendingArrival: { finished: boolean } | null = null
	/** The list and arrival whose Sources were last hurried, so each asks once. */
	let hurriedEnd = ''

	function clearSearchTimer() {
		if (searchTimer !== undefined)
			deps.timers.clearTimeout(searchTimer as never)
		searchTimer = undefined
		searchDone?.()
		searchDone = undefined
	}

	async function loadFirst(target: Shown) {
		const mine = ++revision
		update({ loading: true, loadingMore: false, error: null, moreError: null })
		try {
			const page = await deps.listPosts(target.userId, target.query, {
				order: target.order,
			})
			if (mine !== revision || shown !== target || disposed) return
			rememberPostKeys(page.posts.map((post) => post.postId))
			update({
				view: target.view,
				items: page.posts,
				nextCursor: page.nextCursor,
				endCursor: page.endCursor ?? null,
				foundBefore: page.foundBefore ?? null,
				count: page.count ?? page.posts.length,
				listCount: page.listCount ?? page.count ?? page.posts.length,
				loading: false,
				loadingMore: false,
			})
		} catch (error) {
			if (mine !== revision || shown !== target || disposed) return
			// The list loads again from the start (Try again): nothing to catch up.
			pendingArrival = null
			update({
				view: target.view,
				items: [],
				nextCursor: null,
				endCursor: null,
				foundBefore: null,
				loading: false,
				error: api.errorMessage(error),
			})
			return
		}
		// Not awaited: `show` and `reload` resolve when their list is in.
		void afterBusy()
	}

	/**
	 * Older Posts of a shown Source arrived: a page was stored, or (`finished`)
	 * the load ended. Handled after the request in flight, as that request may
	 * have been read before they were stored.
	 */
	async function arrived(finished: boolean, replayed: boolean) {
		const target = shown
		const query = target?.query
		if (
			!target ||
			!query ||
			disposed ||
			(query.list !== 'subscription' && query.list !== 'topic')
		)
			return
		// Older Posts are read and never Favorites: these filters hide them,
		// so only the list's full count changes, once the load ends.
		const hidden = !!(query.unread || query.favorites)
		if (hidden && !finished) return
		// The end row asks again for the Source's next page (`reachEnd`).
		if (!replayed) update({ olderPages: current.olderPages + 1 })
		if (current.loading || current.loadingMore || catchingUp) {
			pendingArrival = {
				finished: finished || (pendingArrival?.finished ?? false),
			}
			return
		}
		if (target.order !== 'newest' && !hidden) {
			// Older Posts sort first: the list loads again once they all arrived.
			if (finished) await loadFirst(target)
			return
		}
		// A list showing its load error waits for Try again.
		if (current.error) return
		catchingUp = true
		try {
			if (hidden) await recount(target)
			else if (finished) {
				changedDuringRelist = new Map()
				try {
					await relist(target)
				} finally {
					changedDuringRelist = null
				}
			} else await continueAtEnd(target)
		} catch {
			// The next arrival tries again; the list keeps what it shows.
		} finally {
			catchingUp = false
		}
		await afterBusy()
	}

	/** Older Posts that arrived while the list was busy. */
	async function afterBusy() {
		const next = pendingArrival
		pendingArrival = null
		if (next) await arrived(next.finished, true)
	}

	/** The list's counts again, from its first page; its rows stay. */
	async function recount(target: Shown) {
		const mine = revision
		const page = await deps.listPosts(target.userId, target.query, {
			order: target.order,
		})
		if (mine !== revision || shown !== target || disposed) return
		update({
			count: page.count ?? current.count,
			listCount: page.listCount ?? current.listCount,
		})
	}

	/**
	 * Lists what was stored after the list's end since it last loaded, when
	 * the list is at its end. A list with more pages gets there by paging.
	 * `counts`: the list's counts are already known (`relist`).
	 */
	async function continueAtEnd(target: Shown, counts?: Counts) {
		if (
			current.nextCursor ||
			// An API without end cursors would list the first page again.
			(!current.endCursor && current.items.length > 0)
		) {
			if (counts) update(counts)
			return
		}
		const mine = revision
		const page = await deps.listPosts(target.userId, target.query, {
			order: target.order,
			...(current.endCursor ? { cursor: current.endCursor } : {}),
		})
		if (mine !== revision || shown !== target || disposed) return
		rememberPostKeys(page.posts.map((post) => post.postId))
		const known = new Set(current.items.map((item) => item.postId))
		const added = page.posts.filter((item) => !known.has(item.postId))
		update({
			items: [...current.items, ...added],
			nextCursor: page.nextCursor,
			endCursor: page.endCursor ?? current.endCursor,
			// Every added Post is in the list with and without its search.
			count: counts?.count ?? page.count ?? current.count + added.length,
			listCount:
				counts?.listCount ?? page.listCount ?? current.listCount + added.length,
			...(page.foundBefore && !current.foundBefore
				? { foundBefore: page.foundBefore }
				: {}),
		})
	}

	/**
	 * The load ended: lists the shown rows again from the start through the
	 * last shown row, so older Posts that sort between them (from another
	 * Source of a Topic, or before undated rows) show and the counts are
	 * right. Rows already shown keep their local state, rows paged in
	 * meanwhile stay after them, and the scroll position stays. A list longer
	 * than `RELIST_PAGES` pages continues at its end instead.
	 */
	async function relist(target: Shown) {
		const mine = revision
		const lastId = current.items.at(-1)?.postId
		const rows: PostSummary[] = []
		let first: api.PostPage | undefined
		let page: api.PostPage | undefined
		let reached = !lastId
		for (let pages = 0; pages < RELIST_PAGES; pages++) {
			page = await deps.listPosts(target.userId, target.query, {
				order: target.order,
				...(page?.nextCursor ? { cursor: page.nextCursor } : {}),
			})
			if (mine !== revision || shown !== target || disposed) return
			first ??= page
			rows.push(...page.posts)
			if (lastId && page.posts.some((post) => post.postId === lastId))
				reached = true
			// The last page: every Post of the list is in `rows`.
			if (!page.nextCursor) reached = true
			if (reached) break
		}
		if (!first || !page) return
		const counts: Counts = {
			count: first.count ?? current.count,
			listCount: first.listCount ?? current.listCount,
		}
		if (!reached) return continueAtEnd(target, counts)
		rememberPostKeys(rows.map((post) => post.postId))
		const through = lastId ? rows.findIndex((row) => row.postId === lastId) : -1
		const lastAt = lastId
			? current.items.findIndex((item) => item.postId === lastId)
			: -1
		// Pages the reader loaded while this ran, after the old last row. When
		// that row is gone, `rows` is the whole list as the server has it, so
		// it and its cursors stand; a Post stored since comes with the next
		// arrival of its still-loading Source.
		const pagedIn =
			through >= 0 && lastAt >= 0 ? current.items.slice(lastAt + 1) : []
		const shownNow = new Map(current.items.map((item) => [item.postId, item]))
		const seen = new Set<string>()
		const items = [...rows, ...pagedIn]
			.filter((row) => !seen.has(row.postId) && seen.add(row.postId))
			.map((row) => {
				const local = shownNow.get(row.postId)
				const changed = changedDuringRelist?.get(row.postId)
				if (!local || !changed) return row
				// What the reader changed while this ran stays (its write may not
				// have landed when the server was read); the rest is the server's.
				const merged: PostSummary = { ...row }
				for (const key of changed) {
					if (local[key] === undefined) delete merged[key]
					else Object.assign(merged, { [key]: local[key] })
				}
				return merged
			})
		update({
			...counts,
			items,
			// A page still on its way keeps the cursor it reads from (its Try
			// again needs it) and sets the cursors when it lands.
			...(pagedIn.length > 0 || current.loadingMore
				? {}
				: {
						nextCursor: page.nextCursor,
						endCursor: page.endCursor ?? current.endCursor,
						// A page that failed meanwhile has nothing left to try again.
						...(page.nextCursor ? {} : { moreError: null }),
					}),
		})
	}

	function removeItems(postIds: ReadonlySet<string>) {
		const items = current.items.filter((item) => !postIds.has(item.postId))
		const removed = current.items.length - items.length
		update({ items, count: Math.max(0, current.count - removed) })
	}

	/** New posts: the read Post leaves and the selection moves to the next unread Post. */
	function depart(postId: string) {
		const index = current.items.findIndex((item) => item.postId === postId)
		if (index === -1) return
		const after = current.items.slice(index + 1).find((item) => !item.read)
		const before = current.items.slice(0, index).findLast((item) => !item.read)
		removeItems(new Set([postId]))
		// Another Post opened while this one was being marked read: it keeps the selection.
		if (opened) return
		update({ focusPostId: (after ?? before)?.postId ?? '', focusIsNext: true })
	}

	/** A Post's personal state changed; leaving the open collection removes it. */
	function patch(
		postId: string,
		change: Partial<
			Pick<PostSummary, 'read' | 'favoriteAt' | 'laterAt' | 'playback'>
		>,
	) {
		const view = current.view
		const left =
			(view === 'favorite' && 'favoriteAt' in change && !change.favoriteAt) ||
			(view === 'later' && 'laterAt' in change && !change.laterAt)
		if (left) return removeItems(new Set([postId]))
		if (changedDuringRelist) {
			const keys = changedDuringRelist.get(postId) ?? new Set()
			for (const key of Object.keys(change) as PersonalField[]) keys.add(key)
			changedDuringRelist.set(postId, keys)
		}
		update({
			items: current.items.map((item) => {
				if (item.postId !== postId) return item
				const next = { ...item, ...change }
				if ('favoriteAt' in change && !change.favoriteAt) delete next.favoriteAt
				if ('laterAt' in change && !change.laterAt) delete next.laterAt
				if (change.read === false) delete next.muted
				return next
			}),
		})
	}

	function stopUndoTimer() {
		if (undoTimer !== undefined) deps.timers.clearTimeout(undoTimer as never)
		undoTimer = undefined
	}

	function startUndoTimer(ms: number) {
		stopUndoTimer()
		undoLeft = ms
		undoStarted = deps.timers.now()
		undoTimer = deps.timers.setTimeout(() => {
			undoTimer = undefined
			update({ undo: null })
		}, ms)
	}

	return {
		subscribe: state.subscribe,
		/**
		 * Shows a view with its filters. A change of search alone waits for a
		 * pause in typing; anything else loads at once. The same list stays.
		 */
		async show(input: {
			userId: string
			view: string
			filters: Filters
			kind: KindFilter
		}) {
			if (disposed) return
			const query = listQuery(input.view, input.filters, input.kind)
			const order = listOrder(input.view, input.filters.sort)
			const key = JSON.stringify([input.userId, input.view, query, order])
			if (shown?.key === key) return
			const searchOnly =
				shown !== null &&
				shown.userId === input.userId &&
				shown.view === input.view &&
				JSON.stringify({ ...shown.query, search: undefined }) ===
					JSON.stringify({ ...query, search: undefined }) &&
				shown.order === order
			const target = {
				userId: input.userId,
				view: input.view,
				query,
				order,
				key,
			}
			shown = target
			// Arrivals for the list this one replaces: it loads fresh.
			pendingArrival = null
			clearSearchTimer()
			if (shown.view !== current.view) {
				update({
					focusPostId: '',
					focusIsNext: false,
					undo: null,
					message: '',
				})
				stopUndoTimer()
			}
			if (searchOnly) {
				// The visible rows still belong to the previous request during the delay.
				update({
					loading: true,
					loadingMore: false,
					error: null,
					moreError: null,
				})
				await new Promise<void>((done) => {
					searchDone = done
					searchTimer = deps.timers.setTimeout(() => {
						searchTimer = undefined
						searchDone = undefined
						done()
					}, SEARCH_DELAY_MS)
				})
				if (shown !== target) return
			}
			await loadFirst(target)
		},
		/** The first page again (new Posts arrived, or after an error). */
		async reload() {
			if (shown && !disposed && searchTimer === undefined)
				await loadFirst(shown)
		},
		/**
		 * The next page, when there is one (infinite scroll). After a failure it
		 * waits for the reader's Try again (`retry`), so it never loops.
		 */
		async loadMore(options: { retry?: boolean } = {}) {
			const target = shown
			const cursor = current.nextCursor
			if (!target || !cursor || current.loadingMore || current.loading) return
			if (current.moreError && !options.retry) return
			const mine = revision
			update({ loadingMore: true, moreError: null })
			try {
				const page = await deps.listPosts(target.userId, target.query, {
					order: target.order,
					cursor,
				})
				if (mine !== revision || shown !== target || disposed) return
				rememberPostKeys(page.posts.map((post) => post.postId))
				const known = new Set(current.items.map((item) => item.postId))
				update({
					items: [
						...current.items,
						...page.posts.filter((item) => !known.has(item.postId)),
					],
					nextCursor: page.nextCursor,
					endCursor: page.endCursor ?? current.endCursor,
					loadingMore: false,
				})
			} catch (error) {
				if (mine !== revision || shown !== target || disposed) return
				update({ loadingMore: false, moreError: api.errorMessage(error) })
			}
			// Older Posts arrived while this page was on its way.
			await afterBusy()
		},
		/**
		 * The reader reached the end of a Subscription's or a Topic's list
		 * (`awaitsOlderPosts`): its Sources still loading older Posts get their
		 * next page sooner. Asks once per list end, and again after each arrival.
		 */
		async reachEnd() {
			const target = shown
			const query = target?.query
			if (!target || !query || current.loading || current.nextCursor) return
			if (query.list !== 'subscription' && query.list !== 'topic') return
			// The row first shows at the list's true end; after that only
			// arrivals move it, so one ask per list and arrival.
			const end = `${target.key}|${current.olderPages}`
			if (end === hurriedEnd) return
			hurriedEnd = end
			try {
				await deps.reachListEnd(target.userId, {
					list: query.list,
					...(query.rssLink ? { rssLink: query.rssLink } : {}),
					...(query.topicId ? { topicId: query.topicId } : {}),
				})
			} catch {
				// No toast: nothing the reader asked for failed. The pages still
				// load at the background pace and the list continues as they do.
				hurriedEnd = ''
			}
		},
		/**
		 * A page of a shown Source's older Posts was stored (`finished`: the
		 * load ended). A Subscription's or a Topic's list in the newest-first
		 * order continues at its end, and lists its rows again in place when
		 * the load ends; in the oldest-first order those Posts sort first, so
		 * the list loads again once the load ends.
		 */
		olderPostsArrived: (finished: boolean) => arrived(finished, false),
		/** The current list request, for the polling fallback. */
		request() {
			return !current.loading && shown
				? {
						userId: shown.userId,
						query: shown.query,
						order: shown.order,
					}
				: null
		},
		/** A Post's personal state changed; leaving the open collection removes it. */
		patch,
		/**
		 * Playback reached about 90% and read a video or podcast. One the reader
		 * already left (the save sent on leaving it answered late) leaves New
		 * posts now; the open one leaves when the reader leaves it.
		 */
		finished(postId: string, playback: PostSummary['playback']) {
			patch(postId, { read: true, playback })
			if (opened?.postId !== postId && current.view === NEW_POSTS)
				depart(postId)
		},
		/** The reader opened a Post. */
		open(post: Pick<PostSummary, 'postId' | 'kind' | 'read'>) {
			if (opened?.postId === post.postId) return
			opened = {
				postId: post.postId,
				kind: post.kind,
				wasUnread: !post.read,
				touched: false,
			}
			update({ focusPostId: post.postId, focusIsNext: false })
		},
		/** The reader changed the open Post's read state itself. */
		touch(postId: string) {
			if (opened?.postId === postId) opened.touched = true
		},
		/**
		 * The reader left the open Post (Back, Esc or another Post). An article
		 * becomes read now; in New posts a read Post leaves the list.
		 */
		async leave(readNow?: boolean) {
			const left = opened
			opened = null
			if (!left || disposed) return
			const item = current.items.find((entry) => entry.postId === left.postId)
			let read = readNow ?? item?.read ?? !left.wasUnread
			if (readsOnLeaving(left, read)) {
				const userId = shown?.userId
				if (!userId) return
				try {
					read = (await deps.setRead(userId, left.postId, true)).read
				} catch (error) {
					fail(error)
					return
				}
				// Another account's list may be open by now.
				if (disposed || shown?.userId !== userId) return
				patch(left.postId, { read })
				deps.onChanged()
			}
			if (read && current.view !== null && holdsUnread(current.view))
				depart(left.postId)
		},
		/** Mark all as read: the unread Posts of this list after its filters, found before it loaded. */
		async markAllRead() {
			const target = shown
			const foundBefore = current.foundBefore
			if (
				!target ||
				!foundBefore ||
				current.loading ||
				current.markingAll ||
				target.query.list === 'favorite' ||
				target.query.list === 'later'
			)
				return
			update({ markingAll: true, message: '' })
			try {
				const { unread: _unread, muted: _muted, ...query } = target.query
				const { batchId, count } = await deps.markListRead(target.userId, {
					...query,
					foundBefore,
				})
				if (disposed || shown !== target) return
				deps.onChanged()
				if (count > 0) {
					update({ undo: { batchId, count, paused: false } })
					startUndoTimer(UNDO_MS)
				}
				// The server knows exactly what changed (and what arrived since): list it again.
				await loadFirst(target)
			} catch (error) {
				if (!disposed) fail(error)
			} finally {
				if (!disposed) update({ markingAll: false })
			}
		},
		/** Undo of Mark all as read: exactly the Posts it marked become unread. */
		async undo() {
			const target = shown
			const undo = current.undo
			if (!target || !undo) return
			stopUndoTimer()
			update({ undo: null })
			try {
				await deps.markPostsUnread(target.userId, undo.batchId)
				if (disposed) return
				deps.onChanged()
				if (shown === target) await loadFirst(target)
			} catch (error) {
				if (!disposed) fail(error)
			}
		},
		dismissUndo() {
			stopUndoTimer()
			update({ undo: null })
		},
		/** Hover or focus holds the Undo toast. */
		pauseUndo() {
			if (!current.undo || current.undo.paused) return
			stopUndoTimer()
			undoLeft = Math.max(0, undoLeft - (deps.timers.now() - undoStarted))
			update({ undo: { ...current.undo, paused: true } })
		},
		resumeUndo() {
			if (!current.undo?.paused) return
			update({ undo: { ...current.undo, paused: false } })
			startUndoTimer(undoLeft)
		},
		dispose() {
			disposed = true
			revision++
			clearSearchTimer()
			stopUndoTimer()
		},
	}
}

export type PostList = ReturnType<typeof createPostList>

export type ListSummary = {
	/** A search or toolbar filter narrows the list. */
	filtered: boolean
	/** Posts the list shows with its filters (New posts: unread Posts). */
	count: number
	/** Posts in the list without its filters. */
	listCount: number
	/** Mark all as read has something it could mark. */
	canMarkAll: boolean
	/** New Posts would show at the top of this list, so the "N new Posts" bar may offer them. */
	offersNewPosts: boolean
}

/**
 * What the open list's header says and allows. New posts counts stay live from
 * the Subscriptions' unread counts; an unfiltered New posts list that loaded
 * empty is caught up even while those counts lag.
 */
export function listSummary(input: {
	view: string
	state: PostListState
	filters: Filters
	kind: KindFilter
	/** The Subscriptions with live unread counts. */
	feeds: TimelineFeed[]
	/** The shown Posts with live read state. */
	items: Pick<PostSummary, 'read'>[]
}): ListSummary {
	const { view, state, filters, kind, feeds, items } = input
	const collection = isCollection(view)
	const filtered =
		!!filters.search.trim() ||
		(!collection && filters.favorites) ||
		(!collection && !holdsUnread(view) && filters.unread) ||
		(collection && (filters.kind !== 'all' || !!filters.source)) ||
		(view === 'later' && (!!filters.length || !!filters.progress))
	const loaded = state.view === view && !state.loading
	const anyUnreadShown = items.some((item) => !item.read)
	const offersNewPosts =
		!collection && !filtered && listOrder(view, filters.sort) === 'newest'
	if (holdsUnread(view)) {
		const unread = feeds
			.filter((feed) => kind === 'all' || sourceKind(feed.kind) === kind)
			.reduce((total, feed) => total + feed.unreadCount, 0)
		const caughtUp =
			!filtered && loaded && !state.nextCursor && state.items.length === 0
		const count = caughtUp ? 0 : filtered ? state.count : unread
		return {
			filtered,
			count,
			listCount: caughtUp ? 0 : unread,
			canMarkAll:
				loaded && !!state.foundBefore && (anyUnreadShown || count > 0),
			offersNewPosts,
		}
	}
	// A Topic's caller passes only the Subscriptions under it.
	const feedUnread =
		topicIdOf(view) !== null
			? feeds
					.filter((feed) => kind === 'all' || sourceKind(feed.kind) === kind)
					.reduce((total, feed) => total + feed.unreadCount, 0)
			: (feeds.find((feed) => feed.rssLink === view)?.unreadCount ?? 0)
	return {
		filtered,
		count: state.count,
		listCount: state.listCount,
		canMarkAll:
			!collection &&
			loaded &&
			!!state.foundBefore &&
			feedUnread > 0 &&
			// With filters on, only when the list shows an unread Post.
			(!filtered || anyUnreadShown),
		offersNewPosts,
	}
}

/**
 * The reader left some of the list's Posts out: with a filter, or in a Topic
 * with a Kind tab. Hidden muted Posts alone don't narrow a list.
 */
export function isNarrowed(
	view: string,
	kind: KindFilter,
	{ filtered }: Pick<ListSummary, 'filtered'>,
): boolean {
	return filtered || (topicIdOf(view) !== null && kind !== 'all')
}

/**
 * The open list waits at its end for older Posts: it is a Subscription's or a
 * Topic's list in the newest-first order, without a filter that hides them
 * (older Posts are read and never Favorites), it has no more pages, and a
 * Source it shows is still loading them. It then ends with "Loading older
 * posts…" and continues as their pages arrive.
 */
export function awaitsOlderPosts(input: {
	view: string
	state: PostListState
	filters: Filters
	kind: KindFilter
	/** A Source the list shows is still loading older Posts. */
	sourceLoading: boolean
}): boolean {
	return input.sourceLoading && atOlderPostsEnd(input)
}

/**
 * The list shows its true end where older Posts would continue: a
 * Subscription's or a Topic's list in the newest-first order, without a
 * filter that hides older Posts (they are read and never Favorites), loaded
 * through its last page.
 */
function atOlderPostsEnd(input: {
	view: string
	state: PostListState
	filters: Filters
	kind: KindFilter
}): boolean {
	const { view, state, filters, kind } = input
	const query = listQuery(view, filters, kind)
	if (query.list !== 'subscription' && query.list !== 'topic') return false
	if (query.unread || query.favorites) return false
	if (listOrder(view, filters.sort) !== 'newest') return false
	return (
		state.view === view &&
		!state.loading &&
		!state.error &&
		!state.moreError &&
		!state.nextCursor
	)
}

/**
 * A line at the end of a list about its older Posts. `sources` names the
 * Sources it is about in a Topic's list, and is empty in a Subscription's.
 */
export type OlderPostsNote =
	| {
			/** `failed` tries again the next day; `unreachable` waits for a Refresh. */
			kind: 'failed' | 'unreachable'
			sources: string[]
	  }
	/** The platform has no older Posts than these. Only in a Subscription's list. */
	| { kind: 'partial'; platform: PartialHistory }

/**
 * What the end of the open list says about its Sources' older Posts: that
 * loading them kept failing (it tries again the next day, or stopped trying). Only where older
 * Posts would continue the list (see `awaitsOlderPosts`) and no search is
 * typed; a Source that loaded its whole history says nothing, unless its
 * platform keeps only part of it. A Topic's list
 * names its Sources; the caller passes only the Subscriptions under it.
 */
export function olderPostsNotes(input: {
	view: string
	state: PostListState
	filters: Filters
	kind: KindFilter
	/** The Subscriptions with live older-Posts states. */
	feeds: Pick<
		TimelineFeed,
		'rssLink' | 'feedTitle' | 'kind' | 'olderPosts' | 'partialHistory'
	>[]
}): OlderPostsNote[] {
	// A search narrows the list to its matches: their end is no list's end,
	// and a search that matches nothing keeps its own empty state.
	if (input.filters.search.trim() || !atOlderPostsEnd(input)) return []
	const topic = topicIdOf(input.view) !== null
	const shown = topic
		? input.feeds.filter(
				(feed) => input.kind === 'all' || sourceKind(feed.kind) === input.kind,
			)
		: input.feeds.filter((feed) => feed.rssLink === input.view)
	const partial = topic ? undefined : shown[0]?.partialHistory
	// A load that failed has more to bring, so its own note shows instead;
	// a list without Posts keeps its empty state.
	if (
		partial &&
		input.state.items.length > 0 &&
		[undefined, 'complete'].includes(shown[0]?.olderPosts)
	)
		return [{ kind: 'partial', platform: partial }]
	return (['failed', 'unreachable'] as const).flatMap((kind) => {
		const about = shown.filter((feed) => feed.olderPosts === kind)
		if (about.length === 0) return []
		const sources = topic
			? about.map((feed) => sourceTitle(feed.feedTitle, feed.rssLink))
			: []
		return [{ kind, sources }]
	})
}

import { writable } from 'svelte/store'
import * as api from '../api.ts'
import { toasts } from '../toasts/toasts.ts'
import type {
	PostListOrder,
	PostListQuery,
	PostSummary,
	SourceKind,
	TimelineFeed,
} from '../api.ts'
import type { Filters } from './filters.ts'
import { rememberPostKeys, topicIdOf, type KindFilter } from './href.ts'
import { sourceKind } from './text.ts'

/** The view key of New posts: unread Posts from every active Subscription. */
export const NEW_POSTS = ''
/** How long the Undo toast of Mark all as read stays, unless it has hover or focus. */
export const UNDO_MS = 8000
/** Search waits for a pause in typing before it asks the server. */
const SEARCH_DELAY_MS = 250

const isCollection = (view: string) => view === 'favorite' || view === 'later'
/** New posts and a Topic hold unread Posts only: a read Post leaves them. */
const holdsUnread = (view: string) =>
	view === NEW_POSTS || topicIdOf(view) !== null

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
	if (topicId)
		return {
			list: 'topic',
			topicId,
			...(kindTab !== 'all' ? { kind: kindTab } : {}),
			...searched,
			...favorites,
		}
	return {
		list: 'subscription',
		rssLink: view,
		...searched,
		...favorites,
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

export type PostListState = {
	/** The shown view, or null before the first `show`. */
	view: string | null
	items: PostSummary[]
	nextCursor: string | null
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

type Opened = {
	postId: string
	kind: SourceKind | undefined
	/** Unread when opened; an article read on close only then. */
	wasUnread: boolean
	/** The reader changed its read state while it was open. */
	touched: boolean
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
	let opened: Opened | null = null
	let undoTimer: unknown
	let undoLeft = 0
	let undoStarted = 0
	let disposed = false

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
				foundBefore: page.foundBefore ?? null,
				count: page.count ?? page.posts.length,
				listCount: page.listCount ?? page.count ?? page.posts.length,
				loading: false,
				loadingMore: false,
			})
		} catch (error) {
			if (mine !== revision || shown !== target || disposed) return
			update({
				view: target.view,
				items: [],
				nextCursor: null,
				foundBefore: null,
				loading: false,
				error: api.errorMessage(error),
			})
		}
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
		update({
			items: current.items.map((item) => {
				if (item.postId !== postId) return item
				const next = { ...item, ...change }
				if ('favoriteAt' in change && !change.favoriteAt) delete next.favoriteAt
				if ('laterAt' in change && !change.laterAt) delete next.laterAt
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
					loadingMore: false,
				})
			} catch (error) {
				if (mine !== revision || shown !== target || disposed) return
				update({ loadingMore: false, moreError: api.errorMessage(error) })
			}
		},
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
			if (isArticle(left.kind) && left.wasUnread && !left.touched && !read) {
				const userId = shown?.userId
				if (!userId) return
				try {
					read = (await deps.setRead(userId, left.postId, true)).read
				} catch (error) {
					fail(error)
					return
				}
				if (disposed) return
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
				const { unread: _unread, ...query } = target.query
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
		(collection && (filters.kind !== 'all' || !!filters.source))
	const loaded = state.view === view && !state.loading
	const anyUnreadShown = items.some((item) => !item.read)
	const offersNewPosts =
		!collection && !filtered && listOrder(view, filters.sort) === 'newest'
	if (holdsUnread(view)) {
		// A Topic's caller passes only the Subscriptions under it.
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
	const feedUnread =
		feeds.find((feed) => feed.rssLink === view)?.unreadCount ?? 0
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

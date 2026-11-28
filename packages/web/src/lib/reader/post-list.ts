import { writable } from 'svelte/store'
import * as api from '../api.ts'
import type {
	PostListOrder,
	PostListQuery,
	PostSummary,
	SourceKind,
} from '../api.ts'
import type { Filters } from './filters.ts'
import { rememberPostKeys, type KindFilter } from './href.ts'

/** The view key of New posts: unread Posts from every active Subscription. */
export const NEW_POSTS = ''
/** How long the Undo toast of Mark all as read stays, unless it has hover or focus. */
export const UNDO_MS = 8000
/** Search waits for a pause in typing before it asks the server. */
const SEARCH_DELAY_MS = 250

const isCollection = (view: string) => view === 'favorite' || view === 'later'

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
	markingAll: boolean
	/** The last Mark all as read, until Undo, dismissal or its time runs out. */
	undo: { postIds: string[]; paused: boolean } | null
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
	toggleRead: typeof api.toggleRead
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
		toggleRead: api.toggleRead,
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

	let shown: Shown | null = null
	let revision = 0
	let searchTimer: unknown
	let opened: Opened | null = null
	let undoTimer: unknown
	let undoLeft = 0
	let undoStarted = 0
	let disposed = false

	function clearSearchTimer() {
		if (searchTimer !== undefined)
			deps.timers.clearTimeout(searchTimer as never)
		searchTimer = undefined
	}

	async function loadFirst(target: Shown) {
		const mine = ++revision
		update({ loading: true, error: null, moreError: null })
		try {
			const page = await deps.listPosts(target.userId, target.query, {
				order: target.order,
			})
			if (mine !== revision || disposed) return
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
			if (mine !== revision || disposed) return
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
		update({ focusPostId: (after ?? before)?.postId ?? '' })
	}

	/** A Post's personal state changed; leaving the open collection removes it. */
	function patch(
		postId: string,
		change: Partial<Pick<PostSummary, 'read' | 'favoriteAt' | 'laterAt'>>,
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
				update({ focusPostId: '', undo: null, message: '' })
				stopUndoTimer()
			}
			if (searchOnly) {
				await new Promise<void>((done) => {
					searchTimer = deps.timers.setTimeout(() => {
						searchTimer = undefined
						done()
					}, SEARCH_DELAY_MS)
				})
				if (shown !== target) return
			}
			await loadFirst(target)
		},
		/** The first page again (new Posts arrived, or after an error). */
		async reload() {
			if (shown && !disposed) await loadFirst(shown)
		},
		/** The next page, when there is one (infinite scroll). */
		async loadMore() {
			const target = shown
			const cursor = current.nextCursor
			if (!target || !cursor || current.loadingMore || current.loading) return
			const mine = revision
			update({ loadingMore: true, moreError: null })
			try {
				const page = await deps.listPosts(target.userId, target.query, {
					order: target.order,
					cursor,
				})
				if (mine !== revision || disposed) return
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
				if (mine !== revision || disposed) return
				update({ loadingMore: false, moreError: api.errorMessage(error) })
			}
		},
		/** The current list request, for the polling fallback. */
		request() {
			return (
				shown && {
					userId: shown.userId,
					query: shown.query,
					order: shown.order,
				}
			)
		},
		/** A Post's personal state changed; leaving the open collection removes it. */
		patch,
		/** The reader opened a Post. */
		open(post: Pick<PostSummary, 'postId' | 'kind' | 'read'>) {
			if (opened?.postId === post.postId) return
			opened = {
				postId: post.postId,
				kind: post.kind,
				wasUnread: !post.read,
				touched: false,
			}
			update({ focusPostId: post.postId })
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
					read = (await deps.toggleRead(userId, left.postId)).read
				} catch (error) {
					update({ message: api.errorMessage(error) })
					return
				}
				if (disposed) return
				patch(left.postId, { read })
				deps.onChanged()
			}
			if (read && current.view === NEW_POSTS) depart(left.postId)
		},
		/** Mark all as read: the unread Posts of this list after its filters, found before it loaded. */
		async markAllRead() {
			const target = shown
			const foundBefore = current.foundBefore
			if (
				!target ||
				!foundBefore ||
				current.markingAll ||
				(target.query.list !== 'new' && target.query.list !== 'subscription')
			)
				return
			update({ markingAll: true, message: '' })
			try {
				const { unread: _unread, ...query } = target.query
				const { postIds } = await deps.markListRead(target.userId, {
					...query,
					foundBefore,
				})
				if (disposed || shown !== target) return
				const marked = new Set(postIds)
				if (target.view === NEW_POSTS) removeItems(marked)
				else
					update({
						items: current.items.map((item) =>
							marked.has(item.postId) ? { ...item, read: true } : item,
						),
					})
				deps.onChanged()
				if (postIds.length === 0) return
				update({ undo: { postIds, paused: false } })
				startUndoTimer(UNDO_MS)
				if (current.items.length === 0 && current.nextCursor)
					await loadFirst(target)
			} catch (error) {
				if (!disposed) update({ message: api.errorMessage(error) })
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
				const { postIds } = await deps.markPostsUnread(
					target.userId,
					undo.postIds,
				)
				if (disposed) return
				deps.onChanged()
				if (shown !== target) return
				if (target.view === NEW_POSTS) return await loadFirst(target)
				const restored = new Set(postIds)
				update({
					items: current.items.map((item) =>
						restored.has(item.postId) ? { ...item, read: false } : item,
					),
				})
			} catch (error) {
				if (!disposed) update({ message: api.errorMessage(error) })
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

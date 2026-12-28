import type { PostSummary, TimelineFeed } from '../api.ts'
import type { ShortcutHandlers } from '../shortcuts/dispatch.ts'
import { readerHref, type KindFilter } from './href.ts'
import { httpLink, sourceKind } from './text.ts'

/** A manual refresh waits five minutes after the last one. */
const MANUAL_REFRESH_COOLDOWN_MS = 300000

/** When a Subscription can be refreshed by hand again (0: now). */
export function refreshAvailableAt(feed: TimelineFeed): number {
	return Math.max(
		feed.refresh?.manualAt
			? feed.refresh.manualAt + MANUAL_REFRESH_COOLDOWN_MS
			: 0,
		feed.refresh?.retryAt ?? 0,
	)
}

/** What the reader shows now, as the shortcuts see it. */
export type ReaderShortcutView = {
	kind: KindFilter
	/** The open list: New posts (empty), a Subscription link, `favorite` or `later`. */
	source: string
	post: string
	/**
	 * The selected row while no Post is open: after a read Post leaves New
	 * posts, the next unread Post. Empty when nothing is selected.
	 */
	focusPostId: string
	/** The selected row follows a Post that left the list, so j opens the row itself. */
	focusIsNext: boolean
	/** The Post list as shown (filters, search and sort applied). */
	items: PostSummary[]
	/** The open Post, even after it left the list (a read Post leaves New posts). */
	openPost: Pick<PostSummary, 'postId' | 'link'> | null
	/** The list has another page to load. */
	hasMore: boolean
	/** The Subscriptions as shown (filters, search and sort applied), before the Kind tab. */
	feeds: TimelineFeed[]
	/** The open Subscription, even when filters hide its row. */
	openFeed: TimelineFeed | null
	/** Mark all as read applies to this list now. */
	canMarkAll: boolean
	/** The Undo toast of Mark all as read is showing. */
	canUndo: boolean
	busy: boolean
	/** A refresh of the open Subscription is running. */
	refreshing: boolean
	now: number
}

export type ReaderShortcutActions = {
	navigate: (href: string) => void
	toggleRead: (postId: string) => void
	toggleCollection: (postId: string, collection: 'favorite' | 'later') => void
	refresh: () => void
	addSource: () => void
	selectKind: (kind: KindFilter) => void
	focusSearch: () => void
	openOriginal: (url: string) => void
	copyLink: (url: string) => void
	markAllRead: () => void
	undo: () => void
	loadMore: () => void
}

/** The neighbour of `index` in a list; from no selection, its first or last. */
export function step<T>(list: T[], index: number, by: 1 | -1): T | undefined {
	if (list.length === 0) return undefined
	if (index < 0) return by === 1 ? list[0] : list[list.length - 1]
	return list[index + by]
}

/** The keys that act on the open Post, wherever it is open; without one they do nothing. */
export function openPostShortcuts(
	view: () => Pick<ReaderShortcutView, 'openPost' | 'busy'>,
	actions: Pick<
		ReaderShortcutActions,
		'toggleRead' | 'toggleCollection' | 'openOriginal' | 'copyLink'
	>,
): ShortcutHandlers {
	const withOpenPost = (run: (post: { postId: string }) => void) => () => {
		const { openPost, busy } = view()
		if (openPost && !busy) run(openPost)
	}
	const withLink = (run: (link: string) => void) => () => {
		const link = httpLink(view().openPost?.link ?? '')
		if (link) run(link)
	}
	return {
		'post.toggleRead': withOpenPost((post) => actions.toggleRead(post.postId)),
		'post.favorite': withOpenPost((post) =>
			actions.toggleCollection(post.postId, 'favorite'),
		),
		'post.later': withOpenPost((post) =>
			actions.toggleCollection(post.postId, 'later'),
		),
		'post.openOriginal': withLink(actions.openOriginal),
		'post.copyLink': withLink(actions.copyLink),
	}
}

/**
 * The reader's shortcut handlers. Each reads the view when the key is pressed
 * and does nothing when its action does not apply (no open Post, say).
 */
export function readerShortcuts(
	view: () => ReaderShortcutView,
	actions: ReaderShortcutActions,
): ShortcutHandlers {
	const movePost = (by: 1 | -1) => {
		const { items, post, focusPostId, focusIsNext, kind, source, hasMore } =
			view()
		const selected = post || focusPostId
		const index = items.findIndex((item) => item.postId === selected)
		// The Post just left departed New posts: the selected row is already the next one.
		const next =
			!post && focusIsNext && index >= 0 && by === 1
				? items[index]
				: step(items, index, by)
		if (next) {
			actions.navigate(readerHref({ kind, source, post: next.postId }))
			return
		}
		// Past the last loaded Post: the next page, as scrolling would load it.
		if (by === 1 && hasMore && items.length > 0) actions.loadMore()
	}
	const moveSubscription = (by: 1 | -1) => {
		const { feeds, kind, source } = view()
		const shown =
			kind === 'all'
				? feeds
				: feeds.filter((feed) => sourceKind(feed.kind) === kind)
		const index = shown.findIndex((feed) => feed.rssLink === source)
		const next = step(shown, index, by)
		if (next) actions.navigate(readerHref({ kind, source: next.rssLink }))
	}
	return {
		...openPostShortcuts(view, actions),
		'post.next': () => movePost(1),
		'post.previous': () => movePost(-1),
		'subscription.next': () => moveSubscription(1),
		'subscription.previous': () => moveSubscription(-1),
		'post.close': () => {
			const { kind, source, post } = view()
			if (post) actions.navigate(readerHref({ kind, source }))
		},
		'subscription.refresh': () => {
			const { openFeed: feed, busy, refreshing, now } = view()
			if (!feed || busy || refreshing || refreshAvailableAt(feed) > now) return
			actions.refresh()
		},
		'list.markAllRead': () => {
			const { canMarkAll, busy, post } = view()
			// Like its button, which is hidden while a Post is open.
			if (canMarkAll && !busy && !post) actions.markAllRead()
		},
		'list.undo': () => {
			if (view().canUndo) actions.undo()
		},
		'source.add': actions.addSource,
		'search.focus': actions.focusSearch,
		'kind.all': () => actions.selectKind('all'),
		'kind.posts': () => actions.selectKind('posts'),
		'kind.video': () => actions.selectKind('video'),
		'kind.podcast': () => actions.selectKind('podcast'),
	}
}

import { writable } from 'svelte/store'
import { toasts } from '../toasts/toasts.ts'
import * as api from '../api.ts'
import { messages as m } from '../i18n/en.ts'
import type { NotificationItem } from '../api.ts'
import type { Realtime } from '../realtime/state.ts'
import { sharedRealtime } from '../realtime/state.ts'
import {
	appendPage,
	isUnread,
	markedRead,
	mergeFirstPage,
	newestCount,
	type AppliedCount,
	type ServerCount,
} from './feed-rules.ts'

/** Notifications per request. */
export const FEED_PAGE_SIZE = 20

export type FeedStatus = 'idle' | 'loading' | 'ready' | 'error'

export type NotificationFeedState = {
	status: FeedStatus
	items: NotificationItem[]
	/** Null on the last page. */
	nextCursor: string | null
	unreadCount: number
	loadingMore: boolean
	/** The last "load more" failed; shown beside its retry. */
	loadMoreFailed: boolean
	markingAll: boolean
	/** Mark all read asks first: it can't be undone (DESIGN.md → Confirming writes). */
	confirmingMarkAll: boolean
	message: string
}

type Effects = {
	list: typeof api.listNotifications
	count: () => Promise<ServerCount>
	markRead: (notificationId: string) => Promise<ServerCount>
	markPostRead: (postId: string) => Promise<ServerCount>
	markAllRead: () => Promise<{ marked?: number } & Partial<ServerCount>>
	realtime: Pick<Realtime, 'on' | 'onRefetch'>
	now: () => string
}

const initial = (): NotificationFeedState => ({
	status: 'idle',
	items: [],
	nextCursor: null,
	unreadCount: 0,
	loadingMore: false,
	loadMoreFailed: false,
	markingAll: false,
	confirmingMarkAll: false,
	message: '',
})

/**
 * The signed-in user's Notification feed: first page, paging, read state and the
 * unread count behind the bell. Live updates arrive through the shared stream:
 * `notification.created` refetches the first page, `unread.changed`
 * (kind notifications) sets the count, and the fallback poll or focus refetch
 * (`onRefetch`) reloads both. Counts can arrive in any order: only one newer than
 * the last applied is shown (`newestCount`). Whoever mounts the signed-in shell
 * calls `start()` once per account and `stop()` on sign-out.
 */
export function createNotificationFeed(overrides: Partial<Effects> = {}) {
	const deps: Effects = {
		list: api.listNotifications,
		count: () => api.getUnreadNotificationCount(),
		markRead: (id) => api.markNotificationRead(id),
		markPostRead: (id) => api.markPostNotificationRead(id),
		markAllRead: () => api.markAllNotificationsRead(),
		realtime: {
			on: (...args) => sharedRealtime().on(...args),
			onRefetch: (...args) => sharedRealtime().onRefetch(...args),
		},
		now: () => new Date().toISOString(),
		...overrides,
	}
	const store = writable<NotificationFeedState>(initial())
	let current = initial()
	store.subscribe((value) => {
		current = value
	})
	const patch = (next: Partial<NotificationFeedState>) =>
		store.set({ ...current, ...next })

	let running = false
	let stopListening: Array<() => void> = []
	/** Bumped by every refresh and sign-out, so older pages are dropped. */
	let revision = 0
	/** Bumped by sign-out: an answer to the account before must not count here. */
	let session = 0
	/** Behind the shown count, which also has this tab's unanswered changes. */
	let applied: AppliedCount = { unreadCount: 0 }

	/** Shows a count from the server if it is newer than the last one. */
	function applyCount(count: ServerCount) {
		const next = newestCount(applied, count)
		if (next === applied) return
		applied = next
		showApplied()
	}

	/** Ends an optimistic change of the count. */
	function showApplied() {
		patch({ unreadCount: applied.unreadCount })
	}

	/** Whether the account that is signed in now is still the same later. */
	function sameSession() {
		const mine = session
		return () => running && mine === session
	}

	/** Loads the first page; `keepMessage` keeps a failure the person still has to read. */
	async function reload(keepMessage: boolean) {
		if (!running) return
		const mine = ++revision
		if (current.status === 'idle') patch({ status: 'loading' })
		try {
			const page = await deps.list({ limit: FEED_PAGE_SIZE })
			if (!running || mine !== revision) return
			// Fall back while the web app is served with an older API.
			const { unreadCount, unreadSequence } =
				page.unreadCount === undefined
					? await deps.count()
					: { ...page, unreadCount: page.unreadCount }
			if (!running || mine !== revision) return
			const items = mergeFirstPage(current.items, page.notifications)
			const keepsOlder = items.length > page.notifications.length
			patch({
				status: 'ready',
				items,
				nextCursor: keepsOlder ? current.nextCursor : page.nextCursor,
				message: keepMessage ? current.message : '',
			})
			applyCount({ unreadCount, unreadSequence })
		} catch (error) {
			if (!running || mine !== revision) return
			if (current.status !== 'ready')
				patch({ status: 'error', message: api.errorMessage(error) })
		}
	}

	function refresh() {
		return reload(false)
	}

	return {
		subscribe: store.subscribe,
		start() {
			if (running) return
			running = true
			stopListening = [
				deps.realtime.on('notification.created', () => void refresh()),
				deps.realtime.on('unread.changed', (payload) => {
					if (payload.kind !== 'notifications') return
					applyCount(payload)
				}),
				deps.realtime.onRefetch(refresh),
			]
			void refresh()
		},
		stop() {
			running = false
			revision += 1
			session += 1
			applied = { unreadCount: 0 }
			for (const off of stopListening) off()
			stopListening = []
			store.set(initial())
		},
		refresh,
		/** Retry after a failed first load. */
		retry() {
			patch({ status: 'idle', message: '' })
			return refresh()
		},
		async loadMore() {
			const cursor = current.nextCursor
			if (!running || !cursor || current.loadingMore) return
			const mine = revision
			patch({ loadingMore: true, loadMoreFailed: false })
			try {
				const page = await deps.list({ cursor, limit: FEED_PAGE_SIZE })
				if (!running || mine !== revision) return patch({ loadingMore: false })
				patch({
					items: appendPage(current.items, page.notifications),
					nextCursor: page.nextCursor,
					loadingMore: false,
				})
			} catch {
				if (running) patch({ loadingMore: false, loadMoreFailed: true })
			}
		},
		/** Mark one Notification read as the user opens it; the count follows the server's answer. */
		async open(item: NotificationItem) {
			if (!isUnread(item)) return
			const signedIn = sameSession()
			const id = item.notificationId
			const readAt = deps.now()
			patch({
				items: markedRead(current.items, id, readAt),
				unreadCount: Math.max(0, current.unreadCount - 1),
			})
			try {
				const count = await deps.markRead(id)
				if (!signedIn()) return
				applyCount(count)
				showApplied()
			} catch {
				if (!signedIn()) return
				// Navigation already happened; reload the truth rather than guess.
				showApplied()
				void refresh()
			}
		},
		/**
		 * The reader opened a Post. The server reads its single-Post Notification
		 * every time, loaded here or not and whether or not the Post was already
		 * read; a loaded one reads at once. Grouped Notifications are read only by
		 * clicking them (the server decides; this only mirrors it for display).
		 */
		async openedPost(postId: string) {
			const signedIn = sameSession()
			const loaded = current.items.find(
				(item) =>
					item.type === 'new_post' &&
					isUnread(item) &&
					item.post.postId === postId,
			)
			if (loaded)
				patch({
					items: markedRead(current.items, loaded.notificationId, deps.now()),
					unreadCount: Math.max(0, current.unreadCount - 1),
				})
			try {
				const count = await deps.markPostRead(postId)
				if (!signedIn()) return
				applyCount(count)
				showApplied()
			} catch {
				if (!signedIn()) return
				showApplied()
				void refresh()
			}
		},
		/** Mark all read in the panel or page: opens the confirmation. */
		requestMarkAll() {
			if (running && !current.markingAll && current.unreadCount > 0)
				patch({ confirmingMarkAll: true })
		},
		cancelMarkAll() {
			patch({ confirmingMarkAll: false })
		},
		/**
		 * The confirmation's Mark all read. Marks everything read at once, then
		 * reloads the first page either way: a reload already running may hold the
		 * state from before, and Notifications can arrive meanwhile. Success keeps the
		 * marks even if a stale reload answered; the reload brings what arrived after
		 * it. The count is 0 until the server sends a newer one, in this answer or
		 * any other way (the answer has none when the server could not count).
		 * A failure puts back only the marks this made and that nothing replaced,
		 * shows the server's newest count again, and keeps its message.
		 */
		async markAllRead() {
			if (!running || current.markingAll || current.unreadCount === 0) return
			const marked = new Set(
				current.items.filter(isUnread).map((item) => item.notificationId),
			)
			const signedIn = sameSession()
			const at = deps.now()
			// Drop a reload already running; its answer may predate this.
			revision += 1
			patch({
				confirmingMarkAll: false,
				markingAll: true,
				items: markedRead(current.items, null, at),
				unreadCount: 0,
				message: '',
			})
			try {
				const { unreadCount, unreadSequence } = await deps.markAllRead()
				if (!signedIn()) return
				patch({
					markingAll: false,
					items: current.items.map((item) =>
						marked.has(item.notificationId) && item.readAt === null
							? { ...item, readAt: at }
							: item,
					),
				})
				if (unreadCount !== undefined) {
					applyCount({ unreadCount, unreadSequence })
					showApplied()
				}
				toasts.success(m.toast.notificationsRead)
				void refresh()
			} catch (error) {
				if (!signedIn()) return
				const message = m.notifyFeed.markAllFailed(api.errorMessage(error))
				patch({
					markingAll: false,
					items: current.items.map((item) =>
						marked.has(item.notificationId) && item.readAt === at
							? { ...item, readAt: null }
							: item,
					),
					unreadCount: applied.unreadCount,
					message,
				})
				toasts.error(message)
				void reload(true)
			}
		},
	}
}

export type NotificationFeed = ReturnType<typeof createNotificationFeed>

export const notificationFeed = createNotificationFeed()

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
	count: typeof api.getUnreadNotificationCount
	markRead: typeof api.markNotificationRead
	markPostRead: typeof api.markPostNotificationRead
	markAllRead: typeof api.markAllNotificationsRead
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
 * (`onRefetch`) reloads both. Whoever mounts the signed-in shell calls
 * `start()` once and `stop()` on sign-out.
 */
export function createNotificationFeed(overrides: Partial<Effects> = {}) {
	const deps: Effects = {
		list: api.listNotifications,
		count: api.getUnreadNotificationCount,
		markRead: api.markNotificationRead,
		markPostRead: api.markPostNotificationRead,
		markAllRead: api.markAllNotificationsRead,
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
	/** Bumped by every refresh, count push and sign-out, so older responses are dropped. */
	let revision = 0
	let countRevision = 0
	/** Bumped whenever the count is written from the server (a push or a fetch). */
	let countWrites = 0

	/** Loads the first page; `keepMessage` keeps a failure the person still has to read. */
	async function reload(keepMessage: boolean) {
		if (!running) return
		const mine = ++revision
		const mineCount = countRevision
		if (current.status === 'idle') patch({ status: 'loading' })
		try {
			const page = await deps.list({ limit: FEED_PAGE_SIZE })
			if (!running || mine !== revision) return
			// Fall back while the web app is served with an older API.
			const unreadCount = page.unreadCount ?? (await deps.count())
			if (!running || mine !== revision) return
			const items = mergeFirstPage(current.items, page.notifications)
			const keepsOlder = items.length > page.notifications.length
			if (mineCount === countRevision) countWrites += 1
			patch({
				status: 'ready',
				items,
				nextCursor: keepsOlder ? current.nextCursor : page.nextCursor,
				// A newer pushed count wins over this fetch's.
				unreadCount:
					mineCount === countRevision ? unreadCount : current.unreadCount,
				message: keepMessage ? current.message : '',
			})
		} catch (error) {
			if (!running || mine !== revision) return
			if (current.status !== 'ready')
				patch({ status: 'error', message: api.errorMessage(error) })
		}
	}

	function refresh() {
		return reload(false)
	}

	function setCount(unreadCount: number) {
		countRevision += 1
		countWrites += 1
		patch({ unreadCount: Math.max(0, Math.floor(unreadCount)) })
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
					setCount(payload.unreadCount)
				}),
				deps.realtime.onRefetch(refresh),
			]
			void refresh()
		},
		stop() {
			running = false
			revision += 1
			countRevision += 1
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
			const id = item.notificationId
			const readAt = deps.now()
			patch({
				items: markedRead(current.items, id, readAt),
				unreadCount: Math.max(0, current.unreadCount - 1),
			})
			try {
				const result = await deps.markRead(id)
				if (running) setCount(result.unreadCount)
			} catch {
				// Navigation already happened; reload the truth rather than guess.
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
				const result = await deps.markPostRead(postId)
				if (running) setCount(result.unreadCount)
			} catch {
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
		 * state from before, and Notifications can arrive meanwhile. Success applies
		 * the server's count (or 0 when it could not count) and keeps the marks even
		 * if a stale reload answered; the reload brings what arrived after it.
		 * A failure puts back only the marks this made and that nothing replaced,
		 * keeps a count the server sent meanwhile, and keeps its message.
		 */
		async markAllRead() {
			if (!running || current.markingAll || current.unreadCount === 0) return
			const marked = new Set(
				current.items.filter(isUnread).map((item) => item.notificationId),
			)
			const before = {
				unreadCount: current.unreadCount,
				countWrites,
			}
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
				const result = await deps.markAllRead()
				if (!running) return
				patch({
					markingAll: false,
					items: current.items.map((item) =>
						marked.has(item.notificationId) && item.readAt === null
							? { ...item, readAt: at }
							: item,
					),
				})
				// The server counts after marking, so its answer wins over any count
				// that arrived meanwhile; the reload below adds what came after it.
				if (result.unreadCount !== undefined) setCount(result.unreadCount)
				// No count (the server could not count): a count that arrived while
				// this ran may predate the marking, so go back to 0 until the reload.
				else if (before.countWrites !== countWrites) setCount(0)
				toasts.success(m.toast.notificationsRead)
				void refresh()
			} catch (error) {
				if (!running) return
				const message = m.notifyFeed.markAllFailed(api.errorMessage(error))
				patch({
					markingAll: false,
					items: current.items.map((item) =>
						marked.has(item.notificationId) && item.readAt === at
							? { ...item, readAt: null }
							: item,
					),
					unreadCount:
						before.countWrites === countWrites
							? before.unreadCount
							: current.unreadCount,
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

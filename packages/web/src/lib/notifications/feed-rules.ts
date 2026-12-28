import type { NotificationItem } from '../api.ts'
import { readerHref } from '../reader/href.ts'

/** Where opening a Notification goes: the Post, the Source's unread Posts, or the Digest page. */
export function notificationHref(item: NotificationItem): string {
	switch (item.type) {
		case 'new_post':
			return readerHref({
				kind: 'all',
				source: item.source.rssLink,
				post: item.post.postId,
			})
		case 'new_posts_burst':
			return readerHref({
				kind: 'all',
				source: item.source.rssLink,
				unread: true,
			})
		case 'digest':
			return `/digests/${encodeURIComponent(item.digest.digestId)}`
	}
}

/** An unread count from the server; an API from before #73 sends no sequence. */
export type ServerCount = { unreadCount: number; unreadSequence?: number }

/** The newest count the server has sent this account. */
export type AppliedCount = ServerCount & {
	/** The latest count came without a sequence, so it has no place in the order. */
	unordered?: boolean
}

/**
 * The newer of the applied count and one that just arrived; the same object when
 * the arrival changes nothing. Equal sequences mean the same count. A count
 * without a sequence (a rolling deploy) wins as the latest to arrive, until the
 * next ordered one that isn't older than the last.
 */
export function newestCount(
	applied: AppliedCount,
	{ unreadCount, unreadSequence }: ServerCount,
): AppliedCount {
	const last = applied.unreadSequence
	if (unreadSequence === undefined)
		return { unreadCount, unreadSequence: last, unordered: true }
	if (last !== undefined) {
		if (unreadSequence < last) return applied
		if (unreadSequence === last && !applied.unordered) return applied
	}
	return { unreadCount, unreadSequence }
}

export function isUnread(item: NotificationItem): boolean {
	return item.readAt === null
}

/** Posts in a Digest beyond the titles shown ("+N more"). */
export function moreCount(item: NotificationItem): number {
	if (item.type !== 'digest') return 0
	return Math.max(0, item.digest.postCount - item.digest.titles.length)
}

/** A fresh first page over what is loaded: fresh items win and lead, older loaded items follow. */
export function mergeFirstPage(
	current: NotificationItem[],
	fresh: NotificationItem[],
): NotificationItem[] {
	const ids = new Set(fresh.map((item) => item.notificationId))
	const oldest = fresh.at(-1)?.createdAt ?? ''
	return [
		...fresh,
		...current.filter(
			(item) => !ids.has(item.notificationId) && item.createdAt <= oldest,
		),
	]
}

/** The next page appended, skipping anything already shown. */
export function appendPage(
	current: NotificationItem[],
	next: NotificationItem[],
): NotificationItem[] {
	const ids = new Set(current.map((item) => item.notificationId))
	return [...current, ...next.filter((item) => !ids.has(item.notificationId))]
}

export function markedRead(
	items: NotificationItem[],
	notificationId: string | null,
	readAt: string,
): NotificationItem[] {
	return items.map((item) =>
		(notificationId === null || item.notificationId === notificationId) &&
		item.readAt === null
			? { ...item, readAt }
			: item,
	)
}

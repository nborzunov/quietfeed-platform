import type { NotificationSettings, SubscriptionNotify } from '../api.ts'

/** The global channels as the settings expose them; in-app is always on. */
export type Channels = NotificationSettings['channels']

export type NotifyChange = { notify?: boolean; email?: boolean }

/**
 * Mirrors the API rule (`Subscription.changeNotify`) so a Notify change shows
 * before the response arrives; the response then replaces it. Turning Notify on
 * preselects Email when the global Email channel is on.
 */
export function applyNotifyChange<
	T extends Pick<SubscriptionNotify, 'notify' | 'email'>,
>(subscription: T, change: NotifyChange, channels: Channels): T {
	const notify = change.notify ?? subscription.notify
	let email = change.email ?? subscription.email
	if (change.email === undefined && notify && !subscription.notify)
		email = channels.email
	return { ...subscription, notify, email }
}

export function notifyCount(subscriptions: SubscriptionNotify[]): number {
	return subscriptions.filter((subscription) => subscription.notify).length
}

/** Case-insensitive title search; the link stands in for a missing title. */
export function searchSubscriptions(
	subscriptions: SubscriptionNotify[],
	query: string,
): SubscriptionNotify[] {
	const needle = query.trim().toLowerCase()
	if (!needle) return subscriptions
	return subscriptions.filter((subscription) =>
		(subscription.feedTitle ?? subscription.rssLink)
			.toLowerCase()
			.includes(needle),
	)
}

export function detectTimezone(): string | null {
	try {
		return Intl.DateTimeFormat().resolvedOptions().timeZone || null
	} catch {
		return null
	}
}

/** Zones for the picker, always including the saved one. */
export function timezoneOptions(current: string | null): string[] {
	let zones: string[] = []
	try {
		zones = Intl.supportedValuesOf('timeZone')
	} catch {
		zones = []
	}
	const all = new Set(zones)
	all.add('UTC')
	if (current) all.add(current)
	return [...all].sort((a, b) => a.localeCompare(b))
}

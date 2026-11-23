import type { NotificationSettings, SubscriptionNotify } from '../api.ts'

/** The global channels as the settings expose them; in-app is always on. */
export type Channels = NotificationSettings['channels']

/**
 * While global Email is off, every Email input is disabled. The saved choice stays
 * visible and is applied again when Email is re-enabled.
 */
export function emailInputDisabled(channels: Channels): boolean {
	return !channels.email
}

/** Turning Notify on preselects the global channels that are currently enabled. */
export function preselectedEmail(channels: Channels): boolean {
	return channels.email
}

export type NotifyChange = { notify?: boolean; email?: boolean }

/** Mirrors the API rule so a Notify change can be shown before the response arrives. */
export function applyNotifyChange<
	T extends Pick<SubscriptionNotify, 'notify' | 'email'>,
>(subscription: T, change: NotifyChange, channels: Channels): T {
	const notify = change.notify ?? subscription.notify
	let email = change.email ?? subscription.email
	if (change.email === undefined && notify && !subscription.notify)
		email = preselectedEmail(channels)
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

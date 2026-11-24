import type { NotificationSettings, SubscriptionNotify } from '../api.ts'
// The one runtime import from the API, allowed because the file imports nothing
// (see `realtime/events.ts`; enforced by `rules.shared.test.ts`).
import {
	applyNotifyChange as applyNotifyRule,
	type NotifyChange,
} from '../../../../api/src/domain/subscriptions/notifyChange.ts'

/** The global channels as the settings expose them; in-app is always on. */
export type Channels = NotificationSettings['channels']

export type { NotifyChange }

/**
 * Shows a Notify change before the response arrives, using the API's own rule
 * (`Subscription.changeNotify` runs the same function); the response then
 * replaces it.
 */
export function applyNotifyChange<
	T extends Pick<SubscriptionNotify, 'notify' | 'email'>,
>(subscription: T, change: NotifyChange, channels: Channels): T {
	return {
		...subscription,
		...applyNotifyRule(subscription, change, channels.email),
	}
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

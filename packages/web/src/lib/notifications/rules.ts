import type {
	DigestSettings,
	NotificationSettings,
	SubscriptionNotify,
} from '../api.ts'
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

/**
 * Settings tabs with an explicit Save: General holds the time zone and whether
 * global search looks inside Posts; Notifications
 * holds Email, the Digest and per-Subscription Notify.
 */
export type SettingsScope = 'general' | 'notifications'

/** What the Settings page shows: the saved values or the unsaved draft. */
export type SettingsValues = {
	settings: NotificationSettings
	subscriptions: SubscriptionNotify[]
}

/** The writes a Save sends; each maps to one existing endpoint. */
export type PendingChanges = {
	timezone?: string
	search?: NotificationSettings['search']
	channels?: Channels
	digest?: Partial<DigestSettings>
	/** Explicit choices, so the API's Notify-on preselection never applies twice. */
	subscriptions: Array<{ rssLink: string; notify: boolean; email: boolean }>
}

/** The difference between the saved values and the draft, limited to one tab. */
export function pendingChanges(
	saved: SettingsValues,
	draft: SettingsValues,
	scope: SettingsScope,
): PendingChanges {
	const changes: PendingChanges = { subscriptions: [] }
	if (scope === 'general') {
		const timezone = draft.settings.timezone
		if (timezone && timezone !== saved.settings.timezone)
			changes.timezone = timezone
		if (draft.settings.search.text !== saved.settings.search.text)
			changes.search = { text: draft.settings.search.text }
		return changes
	}
	if (draft.settings.channels.email !== saved.settings.channels.email)
		changes.channels = { email: draft.settings.channels.email }
	const digest: Partial<DigestSettings> = {}
	for (const key of Object.keys(draft.settings.digest) as Array<
		keyof DigestSettings
	>) {
		if (draft.settings.digest[key] !== saved.settings.digest[key])
			Object.assign(digest, { [key]: draft.settings.digest[key] })
	}
	if (Object.keys(digest).length > 0) changes.digest = digest
	const before = new Map(saved.subscriptions.map((s) => [s.rssLink, s]))
	for (const subscription of draft.subscriptions) {
		const previous = before.get(subscription.rssLink)
		if (
			previous &&
			(previous.notify !== subscription.notify ||
				previous.email !== subscription.email)
		)
			changes.subscriptions.push({
				rssLink: subscription.rssLink,
				notify: subscription.notify,
				email: subscription.email,
			})
	}
	return changes
}

export function hasPendingChanges(changes: PendingChanges): boolean {
	return (
		changes.timezone !== undefined ||
		changes.search !== undefined ||
		changes.channels !== undefined ||
		changes.digest !== undefined ||
		changes.subscriptions.length > 0
	)
}

/** The draft with one tab's values put back to the saved ones. */
export function discardChanges(
	saved: SettingsValues,
	draft: SettingsValues,
	scope: SettingsScope,
): SettingsValues {
	if (scope === 'general')
		return {
			...draft,
			settings: {
				...draft.settings,
				timezone: saved.settings.timezone,
				search: saved.settings.search,
			},
		}
	return {
		settings: {
			...saved.settings,
			timezone: draft.settings.timezone,
			search: draft.settings.search,
		},
		subscriptions: saved.subscriptions,
	}
}

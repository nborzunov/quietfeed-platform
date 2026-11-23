import { writable } from 'svelte/store'
import * as api from '../api.ts'
import {
	applyNotifyChange,
	detectTimezone,
	notifyCount,
	type NotifyChange,
} from './rules.ts'

type Effects = {
	getSettings: typeof api.getNotificationSettings
	updateTimezone: typeof api.updateTimezone
	updateChannels: typeof api.updateChannels
	updateDigest: typeof api.updateDigestSettings
	listSubscriptions: typeof api.listSubscriptionNotify
	updateSubscription: typeof api.updateSubscriptionNotify
	disableAll: typeof api.disableAllNotify
	detectTimezone: () => string | null
}

export type NotificationSettingsViewState = {
	status: 'loading' | 'ready' | 'error'
	settings: api.NotificationSettings | null
	subscriptions: api.SubscriptionNotify[]
	query: string
	message: string
	disableAllOpen: boolean
	disablingAll: boolean
	/** Number of Subscriptions the confirmation names. */
	disableAllCount: number
}

/** Owns the Settings workflows for time zone, channels, Digest and per-Subscription Notify. */
export function createNotificationSettingsState(
	overrides: Partial<Effects> = {},
) {
	const deps: Effects = {
		getSettings: api.getNotificationSettings,
		updateTimezone: api.updateTimezone,
		updateChannels: api.updateChannels,
		updateDigest: api.updateDigestSettings,
		listSubscriptions: api.listSubscriptionNotify,
		updateSubscription: api.updateSubscriptionNotify,
		disableAll: api.disableAllNotify,
		detectTimezone,
		...overrides,
	}
	const state = writable<NotificationSettingsViewState>({
		status: 'loading',
		settings: null,
		subscriptions: [],
		query: '',
		message: '',
		disableAllOpen: false,
		disablingAll: false,
		disableAllCount: 0,
	})
	let current!: NotificationSettingsViewState
	state.subscribe((value) => {
		current = value
	})
	let disposed = false
	let loading: Promise<void> | undefined

	const patch = (change: Partial<NotificationSettingsViewState>) => {
		if (!disposed) state.update((s) => ({ ...s, ...change }))
	}
	const fail = (error: unknown) => patch({ message: api.errorMessage(error) })

	async function saveSettings(
		work: () => Promise<api.NotificationSettings>,
	): Promise<boolean> {
		patch({ message: '' })
		try {
			patch({ settings: await work() })
			return true
		} catch (error) {
			fail(error)
			return false
		}
	}

	/** The browser's zone is saved the first time the user has none. */
	async function ensureTimezone() {
		if (current.settings?.timezone) return
		const detected = deps.detectTimezone()
		if (!detected) return
		try {
			patch({ settings: await deps.updateTimezone(detected) })
		} catch {
			/* The user can still pick a zone; the Digest keeps running in UTC meanwhile. */
		}
	}

	return {
		subscribe: state.subscribe,
		load(): Promise<void> {
			loading ??= (async () => {
				try {
					const [settings, subscriptions] = await Promise.all([
						deps.getSettings(),
						deps.listSubscriptions(),
					])
					patch({ settings, subscriptions, status: 'ready' })
					await ensureTimezone()
				} catch (error) {
					patch({ status: 'error', message: api.errorMessage(error) })
					loading = undefined
				}
			})()
			return loading
		},
		setQuery: (query: string) => patch({ query }),
		async setTimezone(timezone: string) {
			if (current.settings?.timezone === timezone) return
			await saveSettings(() => deps.updateTimezone(timezone))
		},
		async setEmailChannel(email: boolean) {
			await saveSettings(() => deps.updateChannels({ email }))
		},
		async setDigest(change: Partial<api.DigestSettings>) {
			await ensureTimezone()
			await saveSettings(() => deps.updateDigest(change))
		},
		async setNotify(rssLink: string, change: NotifyChange) {
			const settings = current.settings
			const before = current.subscriptions.find((s) => s.rssLink === rssLink)
			if (!settings || !before) return
			patch({
				message: '',
				subscriptions: current.subscriptions.map((s) =>
					s.rssLink === rssLink
						? applyNotifyChange(s, change, settings.channels)
						: s,
				),
			})
			try {
				const saved = await deps.updateSubscription({ rssLink, ...change })
				patch({
					subscriptions: current.subscriptions.map((s) =>
						s.rssLink === rssLink ? saved : s,
					),
				})
			} catch (error) {
				patch({
					subscriptions: current.subscriptions.map((s) =>
						s.rssLink === rssLink ? before : s,
					),
				})
				fail(error)
			}
		},
		setDisableAllOpen(open: boolean) {
			if (current.disablingAll) return
			patch({
				disableAllOpen: open,
				disableAllCount: notifyCount(current.subscriptions),
			})
		},
		async confirmDisableAll() {
			if (current.disablingAll) return
			patch({ disablingAll: true, message: '' })
			try {
				await deps.disableAll()
				patch({
					subscriptions: current.subscriptions.map((s) => ({
						...s,
						notify: false,
					})),
					disableAllOpen: false,
				})
			} catch (error) {
				fail(error)
			} finally {
				patch({ disablingAll: false })
			}
		},
		dispose() {
			disposed = true
		},
	}
}

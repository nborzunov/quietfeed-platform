import { writable } from 'svelte/store'
import * as api from '../api.ts'
import {
	applyNotifyChange,
	detectTimezone,
	discardChanges,
	hasPendingChanges,
	notifyCount,
	pendingChanges,
	type NotifyChange,
	type SettingsScope,
	type SettingsValues,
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

export type { SettingsScope }
export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

const scopes: SettingsScope[] = ['general', 'notifications']

export type NotificationSettingsViewState = {
	status: 'loading' | 'ready' | 'error'
	/** The draft the page shows; Save sends its differences from `saved`. */
	settings: api.NotificationSettings | null
	subscriptions: api.SubscriptionNotify[]
	/** The values the API last confirmed. */
	saved: SettingsValues | null
	/** Per tab: the draft differs from the saved values. */
	dirty: Record<SettingsScope, boolean>
	saveStatus: Record<SettingsScope, SaveStatus>
	saveMessage: Record<SettingsScope, string>
	query: string
	/** Load and Turn off all failures. */
	message: string
	/** The unsaved-changes confirmation is open. */
	leaveOpen: boolean
	disableAllOpen: boolean
	disablingAll: boolean
	/** Number of Subscriptions the confirmation names. */
	disableAllCount: number
}

/**
 * Owns the Settings workflows for time zone, Email, Digest and per-Subscription
 * Notify. Edits change a draft; `save` sends one tab's differences through the
 * existing endpoints. Turn off all is a confirmed action that applies at once.
 */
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
		saved: null,
		dirty: { general: false, notifications: false },
		saveStatus: { general: 'idle', notifications: 'idle' },
		saveMessage: { general: '', notifications: '' },
		query: '',
		message: '',
		leaveOpen: false,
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
	/** Runs after the user confirms leaving with unsaved changes. */
	let leaving: { proceed: () => void; scopes: SettingsScope[] } | undefined

	const patch = (change: Partial<NotificationSettingsViewState>) => {
		if (!disposed) state.update((s) => ({ ...s, ...change }))
	}

	const draft = (): SettingsValues | null =>
		current.settings
			? { settings: current.settings, subscriptions: current.subscriptions }
			: null

	/** Replaces the draft and/or saved values and recomputes the unsaved state. */
	function apply(next: { draft?: SettingsValues; saved?: SettingsValues }) {
		const values = next.draft ?? draft()
		const saved = next.saved ?? current.saved
		if (!values || !saved) return
		const dirty = {
			general: hasPendingChanges(pendingChanges(saved, values, 'general')),
			notifications: hasPendingChanges(
				pendingChanges(saved, values, 'notifications'),
			),
		}
		const saveStatus = { ...current.saveStatus }
		// An edit after a save replaces its "saved" or error feedback.
		if (next.draft)
			for (const scope of scopes)
				if (saveStatus[scope] !== 'saving') saveStatus[scope] = 'idle'
		patch({
			settings: values.settings,
			subscriptions: values.subscriptions,
			saved,
			dirty,
			saveStatus,
		})
	}

	function edit(change: (values: SettingsValues) => SettingsValues) {
		const values = draft()
		if (values) apply({ draft: change(values) })
	}

	/**
	 * The browser's zone is saved the first time the user has none. It is a default,
	 * not an edit, so it never shows as unsaved.
	 */
	async function ensureTimezone() {
		if (current.saved?.settings.timezone) return
		const detected = deps.detectTimezone()
		if (!detected) return
		try {
			const settings = await deps.updateTimezone(detected)
			const values = draft()
			if (!values || !current.saved) return
			apply({
				saved: {
					...current.saved,
					settings: { ...current.saved.settings, timezone: settings.timezone },
				},
				draft: values.settings.timezone
					? values
					: {
							...values,
							settings: { ...values.settings, timezone: settings.timezone },
						},
			})
		} catch {
			/* The user can still pick a zone; the Digest keeps running in UTC meanwhile. */
		}
	}

	function discard(scope: SettingsScope) {
		const values = draft()
		if (!values || !current.saved) return
		apply({ draft: discardChanges(current.saved, values, scope) })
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
					const values = { settings, subscriptions }
					patch({ status: 'ready', message: '' })
					apply({ saved: values, draft: values })
					await ensureTimezone()
				} catch (error) {
					patch({ status: 'error', message: api.errorMessage(error) })
					loading = undefined
				}
			})()
			return loading
		},
		setQuery: (query: string) => patch({ query }),
		setTimezone(timezone: string) {
			edit((values) => ({
				...values,
				settings: { ...values.settings, timezone },
			}))
		},
		setEmailChannel(email: boolean) {
			edit((values) => ({
				...values,
				settings: { ...values.settings, channels: { email } },
			}))
		},
		setDigest(change: Partial<api.DigestSettings>) {
			edit((values) => ({
				...values,
				settings: {
					...values.settings,
					digest: { ...values.settings.digest, ...change },
				},
			}))
		},
		setNotify(rssLink: string, change: NotifyChange) {
			edit((values) => ({
				...values,
				subscriptions: values.subscriptions.map((s) =>
					s.rssLink === rssLink
						? applyNotifyChange(s, change, values.settings.channels)
						: s,
				),
			}))
		},
		/**
		 * Sends one tab's changes, each through its own endpoint. Every write that
		 * succeeds becomes saved; failed ones stay in the draft for another Save.
		 */
		async save(scope: SettingsScope) {
			const values = draft()
			if (!values || !current.saved || current.saveStatus[scope] === 'saving')
				return
			if (scope === 'notifications' && !current.saved.settings.timezone)
				await ensureTimezone()
			const saved = current.saved
			const changes = pendingChanges(saved, values, scope)
			if (!hasPendingChanges(changes)) return
			patch({
				saveStatus: { ...current.saveStatus, [scope]: 'saving' },
				saveMessage: { ...current.saveMessage, [scope]: '' },
			})
			type Saved = (into: SettingsValues) => SettingsValues
			const writes: Array<Promise<Saved>> = []
			if (changes.timezone)
				writes.push(
					deps.updateTimezone(changes.timezone).then((r) => (into) => ({
						...into,
						settings: { ...into.settings, timezone: r.timezone },
					})),
				)
			if (changes.channels)
				writes.push(
					deps.updateChannels(changes.channels).then((r) => (into) => ({
						...into,
						settings: { ...into.settings, channels: r.channels },
					})),
				)
			if (changes.digest)
				writes.push(
					deps.updateDigest(changes.digest).then((r) => (into) => ({
						...into,
						settings: { ...into.settings, digest: r.digest },
					})),
				)
			for (const change of changes.subscriptions)
				writes.push(
					deps.updateSubscription(change).then((row) => (into) => ({
						...into,
						subscriptions: into.subscriptions.map((s) =>
							s.rssLink === row.rssLink
								? { ...s, notify: row.notify, email: row.email }
								: s,
						),
					})),
				)
			const results = await Promise.allSettled(writes)
			if (disposed) return
			let nextSaved = current.saved ?? saved
			let failure: unknown
			for (const result of results) {
				if (result.status === 'fulfilled') nextSaved = result.value(nextSaved)
				else failure ??= result.reason
			}
			apply({ saved: nextSaved })
			patch({
				saveStatus: {
					...current.saveStatus,
					[scope]: failure === undefined ? 'saved' : 'error',
				},
				saveMessage: {
					...current.saveMessage,
					[scope]: failure === undefined ? '' : api.errorMessage(failure),
				},
			})
		},
		discard,
		/** Any tab has unsaved changes (for the browser's leave prompt). */
		hasUnsaved: () => current.dirty.general || current.dirty.notifications,
		/**
		 * Leaving the page (or one tab, when `scope` is given): proceeds at once when
		 * nothing is unsaved, otherwise asks first.
		 */
		requestLeave(proceed: () => void, scope?: SettingsScope) {
			const affected = scope ? [scope] : scopes
			if (!affected.some((s) => current.dirty[s])) {
				proceed()
				return
			}
			leaving = { proceed, scopes: affected }
			patch({ leaveOpen: true })
		},
		/** Discards the unsaved changes and continues leaving. */
		confirmLeave() {
			const pending = leaving
			leaving = undefined
			patch({ leaveOpen: false })
			if (!pending) return
			for (const scope of pending.scopes) discard(scope)
			pending.proceed()
		},
		cancelLeave() {
			leaving = undefined
			patch({ leaveOpen: false })
		},
		setDisableAllOpen(open: boolean) {
			if (current.disablingAll) return
			patch({
				disableAllOpen: open,
				disableAllCount: notifyCount(current.saved?.subscriptions ?? []),
			})
		},
		async confirmDisableAll() {
			if (current.disablingAll) return
			patch({ disablingAll: true, message: '' })
			try {
				await deps.disableAll()
				const off = (values: SettingsValues): SettingsValues => ({
					...values,
					subscriptions: values.subscriptions.map((s) => ({
						...s,
						notify: false,
					})),
				})
				const values = draft()
				if (values && current.saved)
					apply({ saved: off(current.saved), draft: off(values) })
				patch({ disableAllOpen: false })
			} catch (error) {
				patch({ message: api.errorMessage(error) })
			} finally {
				patch({ disablingAll: false })
			}
		},
		dispose() {
			disposed = true
		},
	}
}

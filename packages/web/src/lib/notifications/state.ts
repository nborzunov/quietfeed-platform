import { writable } from 'svelte/store'
import * as api from '../api.ts'
import { toasts } from '../toasts/toasts.ts'
import { messages as m } from '../i18n/en.ts'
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
	updateSearch: typeof api.updateSearchSettings
	/** Whether search looks inside Posts was saved: the account the app holds is out of date. */
	onSearchSaved: () => void
	updateChannels: typeof api.updateChannels
	updateDigest: typeof api.updateDigestSettings
	listSubscriptions: typeof api.listSubscriptionNotify
	updateSubscription: typeof api.updateSubscriptionNotify
	disableAll: typeof api.disableAllNotify
	detectTimezone: () => string | null
}

export type { SettingsScope }
/** `failed`: every write of the last Save failed; `partly-saved`: only some did. */
export type SaveStatus = 'idle' | 'saving' | 'saved' | 'failed' | 'partly-saved'

/** The Settings tabs that edit a draft and end with a Save. */
export const settingsScopes: readonly SettingsScope[] = [
	'general',
	'notifications',
]

export function isSettingsScope(value: string): value is SettingsScope {
	return (settingsScopes as readonly string[]).includes(value)
}

/** One tab's Save: unsaved changes, the last Save's outcome and why it failed. */
export type ScopeSave = {
	dirty: boolean
	status: SaveStatus
	message: string
}

const idleSave: ScopeSave = { dirty: false, status: 'idle', message: '' }

export type NotificationSettingsViewState = {
	status: 'loading' | 'ready' | 'error'
	/** The draft the page shows; Save sends its differences from `saved`. */
	settings: api.NotificationSettings | null
	subscriptions: api.SubscriptionNotify[]
	/** The values the API last confirmed. */
	saved: SettingsValues | null
	/** Per tab: unsaved changes (the draft differs from `saved`) and the last Save. */
	save: Record<SettingsScope, ScopeSave>
	query: string
	/** Load and Turn off all failures. */
	message: string
	/** The unsaved-changes confirmation is open. */
	leaveOpen: boolean
	disableAllOpen: boolean
	disablingAll: boolean
	/** Subscriptions whose saved Notify is on: what Turn off all would change. */
	disableAllCount: number
	/**
	 * Turn off all waits while the Notifications tab has unsaved changes: it
	 * applies at once, and must never silently drop a draft.
	 */
	disableAllBlocked: boolean
}

/** A Save's outcome from its failed writes (of `writes`). */
function saveOutcome(failures: unknown[], writes: number): Partial<ScopeSave> {
	if (failures.length === 0) return { status: 'saved', message: '' }
	const message = api.failuresMessage(failures)
	if (failures.length === writes) return { status: 'failed', message }
	return { status: 'partly-saved', message }
}

/**
 * Owns the Settings workflows for time zone, search, channels, Digest and per-Subscription
 * Notify. Edits change a draft; `save` sends one tab's differences through the
 * existing endpoints. Turn off all is a confirmed action that applies at once.
 */
export function createNotificationSettingsState(
	overrides: Partial<Effects> = {},
) {
	const deps: Effects = {
		getSettings: api.getNotificationSettings,
		updateTimezone: api.updateTimezone,
		updateSearch: api.updateSearchSettings,
		onSearchSaved: () => {},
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
		save: { general: idleSave, notifications: idleSave },
		query: '',
		message: '',
		leaveOpen: false,
		disableAllOpen: false,
		disablingAll: false,
		disableAllCount: 0,
		disableAllBlocked: false,
	})
	let current!: NotificationSettingsViewState
	state.subscribe((value) => {
		current = value
	})
	let disposed = false
	let loading: Promise<void> | undefined
	/** Runs after the user confirms leaving with unsaved changes. */
	let leaving: (() => void) | undefined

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
		const save = { ...current.save }
		for (const scope of settingsScopes) {
			const dirty = hasPendingChanges(pendingChanges(saved, values, scope))
			// An edit after a Save replaces its "saved" or failure feedback.
			const settled = next.draft && save[scope].status !== 'saving'
			save[scope] = settled
				? { dirty, status: 'idle', message: '' }
				: { ...save[scope], dirty }
		}
		patch({
			settings: values.settings,
			subscriptions: values.subscriptions,
			saved,
			save,
			disableAllCount: notifyCount(saved.subscriptions),
			disableAllBlocked: save.notifications.dirty,
		})
	}

	function edit(change: (values: SettingsValues) => SettingsValues) {
		const values = draft()
		if (values) apply({ draft: change(values) })
	}

	const setChannels = (change: { email?: boolean; push?: boolean }) =>
		edit((values) => ({
			...values,
			settings: {
				...values.settings,
				channels: { ...values.settings.channels, ...change },
			},
		}))

	/**
	 * The browser's zone is saved the first time the user has none. It is a default,
	 * not an edit, so it never shows as unsaved.
	 */
	async function ensureTimezone() {
		// Disposed: the page moved on (maybe to another account); write nothing.
		if (disposed || current.saved?.settings.timezone) return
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

	function setSave(scope: SettingsScope, change: Partial<ScopeSave>) {
		patch({
			save: { ...current.save, [scope]: { ...current.save[scope], ...change } },
		})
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
					if (disposed) return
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
		setSearchText(text: boolean) {
			edit((values) => ({
				...values,
				settings: { ...values.settings, search: { text } },
			}))
		},
		setEmailChannel: (email: boolean) => setChannels({ email }),
		setPushChannel: (push: boolean) => setChannels({ push }),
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
			if (!values || !current.saved || current.save[scope].status === 'saving')
				return
			if (scope === 'notifications' && !current.saved.settings.timezone)
				await ensureTimezone()
			// Disposed while waiting: these drafts belong to an account that's gone.
			if (disposed || !current.saved) return
			const saved = current.saved
			const changes = pendingChanges(saved, values, scope)
			if (!hasPendingChanges(changes)) return
			setSave(scope, { status: 'saving', message: '' })
			type Saved = (into: SettingsValues) => SettingsValues
			const writes: Array<Promise<Saved>> = []
			if (changes.timezone)
				writes.push(
					deps.updateTimezone(changes.timezone).then((r) => (into) => ({
						...into,
						settings: { ...into.settings, timezone: r.timezone },
					})),
				)
			if (changes.search)
				writes.push(
					deps.updateSearch(changes.search).then((r) => {
						deps.onSearchSaved()
						return (into) => ({
							...into,
							settings: { ...into.settings, search: r.search },
						})
					}),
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
								? { ...s, notify: row.notify, email: row.email, push: row.push }
								: s,
						),
					})),
				)
			const results = await Promise.allSettled(writes)
			if (disposed) return
			let nextSaved = current.saved ?? saved
			const failures: unknown[] = []
			for (const result of results) {
				if (result.status === 'fulfilled') nextSaved = result.value(nextSaved)
				else failures.push(result.reason)
			}
			apply({ saved: nextSaved })
			setSave(scope, saveOutcome(failures, results.length))
		},
		discard,
		/** Any tab has unsaved changes. */
		hasUnsaved: () => settingsScopes.some((scope) => current.save[scope].dirty),
		/**
		 * Leaving the Settings page: proceeds at once when nothing is unsaved,
		 * otherwise asks first. Switching tabs keeps every draft, so it never asks.
		 */
		requestLeave(proceed: () => void) {
			if (!settingsScopes.some((scope) => current.save[scope].dirty)) {
				proceed()
				return
			}
			leaving = proceed
			patch({ leaveOpen: true })
		},
		/** Discards every unsaved change and continues leaving. */
		confirmLeave() {
			const proceed = leaving
			leaving = undefined
			patch({ leaveOpen: false })
			if (!proceed) return
			for (const scope of settingsScopes) discard(scope)
			proceed()
		},
		cancelLeave() {
			leaving = undefined
			patch({ leaveOpen: false })
		},
		setDisableAllOpen(open: boolean) {
			if (current.disablingAll) return
			if (open && current.disableAllBlocked) return
			patch({ disableAllOpen: open })
		},
		async confirmDisableAll() {
			if (disposed || current.disablingAll || current.disableAllBlocked) return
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
				toasts.success(m.toast.notifyAllOff)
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

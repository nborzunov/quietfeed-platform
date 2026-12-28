import { writable } from 'svelte/store'
import * as api from '../api.ts'
import type { PushDeviceView } from '../api.ts'
import { messages as m } from '../i18n/en.ts'
import { toasts } from '../toasts/toasts.ts'
import { settlePush } from './account.ts'
import { pushBrowser, type PushBrowser } from './browser.ts'
import { atMost, fetchWithin, REQUEST_MS } from './time.ts'

/** Why this browser can't get push now; the page says what to do about it. */
export type PushProblem = 'blocked' | 'dismissed' | 'unsupported' | 'install'

export type PushViewState = {
	status: 'loading' | 'ready' | 'error'
	/** This browser, while it gets the account's push notifications. */
	here: PushDeviceView | null
	/** The account's other registered browsers, newest first. */
	others: PushDeviceView[]
	problem: PushProblem | null
	/** This browser is being turned on or off. */
	busy: boolean
	/** The browser whose removal is being confirmed. */
	removing: PushDeviceView | null
	removeBusy: boolean
	removeMessage: string
}

type Effects = {
	browser: PushBrowser
	/** Makes this browser's subscription agree with the account first. */
	settle: () => Promise<unknown>
	list: () => Promise<api.PushDevices>
	register: (registration: api.PushRegistration) => Promise<PushDeviceView>
	remove: (deviceId: string) => Promise<unknown>
	/** How long the list waits for `settle`, which waits for other tabs' push work. */
	waitMs: number
	/** How long the API may take to answer with the list. */
	listMs: number
}

/**
 * The browsers that get push notifications, in Settings → Notifications →
 * Channels. Changes apply at once: they belong to a browser, not to the
 * account's draft. Only `turnOn` ever shows the browser's permission question.
 */
export function createPushState(
	accountId: string,
	overrides: Partial<Effects> = {},
) {
	const browser = overrides.browser ?? pushBrowser
	const deps: Effects = {
		browser,
		settle: () => settlePush(accountId, { browser }),
		list: () => api.listPushDevices(),
		register: (registration) =>
			api.registerPushDevice(registration, fetchWithin(REQUEST_MS)),
		remove: (deviceId) =>
			api.removePushDevice(deviceId, fetchWithin(REQUEST_MS)),
		waitMs: 3000,
		listMs: 15_000,
		...overrides,
	}
	const state = writable<PushViewState>({
		status: 'loading',
		here: null,
		others: [],
		problem: null,
		busy: false,
		removing: null,
		removeBusy: false,
		removeMessage: '',
	})
	let current!: PushViewState
	state.subscribe((value) => {
		current = value
	})
	let publicKey: string | null = null
	let dismissed = false
	let disposed = false
	/** The list was read before other push work ended, or couldn't be read again since. */
	let outdated = false

	const patch = (change: Partial<PushViewState>) => {
		if (!disposed) state.update((s) => ({ ...s, ...change }))
	}

	function problem(): PushProblem | null {
		const support = browser.support()
		if (support !== 'ready') return support
		const permission = browser.permission()
		if (permission === 'denied') return 'blocked'
		return dismissed && permission === 'default' ? 'dismissed' : null
	}
	const stopWatching = browser.onPermissionChange(() =>
		patch({ problem: problem() }),
	)

	/** Asks for permission and registers this browser; whether it now gets push. */
	async function turnOn(): Promise<boolean> {
		if (disposed || current.busy) return false
		if (current.here) return true
		if (!publicKey || browser.support() !== 'ready') return false
		const key = publicKey
		patch({ busy: true })
		try {
			// Nothing may be awaited before this: browsers ask only after a press.
			const permission = await browser.requestPermission()
			dismissed = permission === 'default'
			if (permission !== 'granted') return false
			const here = await browser.exclusive(async () => {
				const device = await deps.register(await browser.subscribe(key))
				await browser.remember({ accountId, endpoint: device.endpoint })
				return device
			})
			patch({ here })
			return true
		} catch (error) {
			// The API may have saved it all the same, when only its answer was lost.
			outdated = true
			const read = await readDevices().catch(() => null)
			if (read?.shown.here) {
				const { here } = read.shown
				await browser.remember({ accountId, endpoint: here.endpoint })
				// The others are read again below: one may have been removed meanwhile.
				patch({ here })
				return true
			}
			toasts.error(
				error instanceof api.ApiError
					? api.errorMessage(error)
					: m.push.turnOnFailed,
			)
			return false
		} finally {
			patch({ busy: false, problem: problem() })
			refreshIfOutdated()
		}
	}

	async function readDevices() {
		const [answer, held] = await Promise.all([
			atMost(deps.listMs, deps.list(), () => {
				throw new Error('the list did not come')
			}),
			browser.current().catch(() => null),
		])
		publicKey = answer.publicKey
		const mine = (device: PushDeviceView) => device.endpoint === held?.endpoint
		const here = answer.devices.find(mine) ?? null
		return {
			/** This browser has a subscription the list doesn't know (yet). */
			unlisted: held !== null && here === null,
			shown: { here, others: answer.devices.filter((d) => !mine(d)) },
		}
	}

	/** Reads the list again; after the reader's own change, if one is under way. */
	async function refresh() {
		outdated = true
		while (outdated && !disposed && !current.busy && !current.removeBusy) {
			const { here, others } = current
			const { shown } = await readDevices()
			if (current.busy || current.removeBusy) return
			// Otherwise the reader changed something meanwhile: this may be from before.
			if (current.here === here && current.others === others) {
				outdated = false
				const asked = current.removing?.deviceId
				patch({
					...shown,
					// Already removed: nothing is left to confirm.
					...(shown.others.some(({ deviceId }) => deviceId === asked)
						? {}
						: { removing: null }),
				})
			}
		}
	}
	const refreshIfOutdated = () => {
		if (outdated && !disposed) void refresh().catch(() => {})
	}

	return {
		subscribe: state.subscribe,
		async load() {
			patch({ status: 'loading' })
			try {
				let late = false
				const settled = deps.settle().catch(() => {})
				await atMost(deps.waitMs, settled, () => {
					late = true
				})
				const idle = () => browser.idle().catch(() => true)
				const idleBefore = await idle()
				const { shown, unlisted } = await readDevices()
				const undisturbed = idleBefore && (await idle())
				patch({ status: 'ready', ...shown, problem: problem() })
				if (!late && !unlisted && undisturbed) return
				// Push work still runs, here or in another tab: show what it changes.
				void settled
					.then(() => browser.exclusive(async () => {}))
					.catch(() => {})
					.then(refresh)
					.catch(() => {})
			} catch {
				patch({ status: 'error' })
			}
		},
		turnOn,
		/**
		 * The account's Push channel is being turned on, which also turns on this
		 * browser. False when no browser would get anything: the channel stays off.
		 */
		turnOnChannel: async () => (await turnOn()) || current.others.length > 0,
		async turnOff() {
			const here = current.here
			if (disposed || current.busy || !here) return
			patch({ busy: true })
			try {
				await browser.exclusive(async () => {
					await deps.remove(here.deviceId)
					// The API no longer sends here, so a failure in the browser changes nothing.
					await browser.unsubscribe().catch(() => {})
				})
				patch({ here: null })
			} catch (error) {
				outdated = true
				toasts.error(api.errorMessage(error))
			} finally {
				patch({ busy: false })
				refreshIfOutdated()
			}
		},
		askRemove(device: PushDeviceView) {
			if (!current.removeBusy) patch({ removing: device, removeMessage: '' })
		},
		cancelRemove() {
			if (!current.removeBusy) patch({ removing: null })
		},
		async confirmRemove() {
			const device = current.removing
			if (disposed || !device || current.removeBusy) return
			patch({ removeBusy: true, removeMessage: '' })
			try {
				await deps.remove(device.deviceId)
				patch({
					removing: null,
					others: current.others.filter((d) => d.deviceId !== device.deviceId),
				})
			} catch (error) {
				outdated = true
				patch({ removeMessage: api.errorMessage(error) })
			} finally {
				patch({ removeBusy: false })
				refreshIfOutdated()
			}
		},
		dispose() {
			disposed = true
			stopWatching()
		},
	}
}

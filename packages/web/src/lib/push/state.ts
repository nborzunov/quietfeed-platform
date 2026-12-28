import { writable } from 'svelte/store'
import * as api from '../api.ts'
import type { PushDeviceView } from '../api.ts'
import { messages as m } from '../i18n/en.ts'
import { toasts } from '../toasts/toasts.ts'
import { settlePush } from './account.ts'
import { pushBrowser, type PushBrowser } from './browser.ts'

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
	const deps: Effects = {
		browser: pushBrowser,
		settle: () => settlePush(accountId),
		list: () => api.listPushDevices(),
		register: (registration) => api.registerPushDevice(registration),
		remove: (deviceId) => api.removePushDevice(deviceId),
		...overrides,
	}
	const { browser } = deps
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
			toasts.error(
				error instanceof api.ApiError
					? api.errorMessage(error)
					: m.push.turnOnFailed,
			)
			return false
		} finally {
			patch({ busy: false, problem: problem() })
		}
	}

	return {
		subscribe: state.subscribe,
		async load() {
			patch({ status: 'loading' })
			try {
				await deps.settle()
				const [answer, held] = await browser.exclusive(() =>
					Promise.all([deps.list(), browser.current().catch(() => null)]),
				)
				publicKey = answer.publicKey
				const mine = (device: PushDeviceView) =>
					device.endpoint === held?.endpoint
				patch({
					status: 'ready',
					here: answer.devices.find(mine) ?? null,
					others: answer.devices.filter((device) => !mine(device)),
					problem: problem(),
				})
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
				toasts.error(api.errorMessage(error))
			} finally {
				patch({ busy: false })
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
				patch({ removeMessage: api.errorMessage(error) })
			} finally {
				patch({ removeBusy: false })
			}
		},
		dispose() {
			disposed = true
			stopWatching()
		},
	}
}

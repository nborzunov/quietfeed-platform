import type { PushRegistration } from '../api.ts'
import { pushMemory, type Recalled, type Remembered } from './memory.ts'
import { atMost } from './time.ts'
import { PUSH_LOCK } from './worker.ts'

export type { Remembered }

/** `install`: an iPhone or iPad, where only the Home Screen app gets push. */
export type PushSupport = 'ready' | 'unsupported' | 'install'

/** What the push workflows need from the browser they run in. */
export type PushBrowser = {
	support(): PushSupport
	permission(): NotificationPermission
	/** Shows the browser's question; call it straight from a press. */
	requestPermission(): Promise<NotificationPermission>
	/** The person changed the permission in the browser's own settings. */
	onPermissionChange(listener: () => void): () => void
	/** The subscription this browser holds, if any. */
	current(): Promise<PushRegistration | null>
	/** Subscribes, or keeps the held subscription when it uses this key. Fails when the push service doesn't answer. */
	subscribe(publicKey: string): Promise<PushRegistration>
	/** Ends the subscription; what is remembered can bring Push back. */
	end(): Promise<void>
	/** Ends the subscription and forgets its registration. */
	unsubscribe(): Promise<void>
	/** The registration the API last confirmed, kept beside the subscription. */
	remembered(): Promise<Remembered | null>
	/** The same, telling unreadable storage from nothing remembered. */
	recall(): Promise<Recalled>
	remember(registration: Remembered): Promise<void>
	/** One tab at a time, and for a limited time: a check in one never undoes a registration under way in another. */
	exclusive<T>(work: () => Promise<T>): Promise<T>
	/** Whether no `exclusive` work runs now, in any tab or the worker. */
	idle(): Promise<boolean>
}

/** Built from `src/service-worker`; it only shows and opens notifications. */
export const SERVICE_WORKER_URL = '/service-worker.js'

function keyBytes(publicKey: string): Uint8Array<ArrayBuffer> {
	const base64 = publicKey.replace(/-/g, '+').replace(/_/g, '/')
	return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
}

function sameBytes(a: ArrayBuffer | null, b: Uint8Array): boolean {
	const bytes = new Uint8Array(a ?? new ArrayBuffer(0))
	return bytes.length === b.length && bytes.every((byte, at) => byte === b[at])
}

function registrationOf(subscription: PushSubscription): PushRegistration {
	const { keys } = subscription.toJSON()
	return {
		endpoint: subscription.endpoint,
		keys: { p256dh: keys?.p256dh ?? '', auth: keys?.auth ?? '' },
	}
}

/** Chromium's address for a subscription that ended for good. */
const isDead = ({ endpoint }: PushSubscription) =>
	new URL(endpoint).hostname.endsWith('.invalid')

/** iPadOS calls itself a Mac; Macs have no touch screen. */
const isAppleMobile = ({ userAgent, maxTouchPoints }: Navigator) =>
	/iPhone|iPad|iPod/.test(userAgent) ||
	(/Macintosh/.test(userAgent) && maxTouchPoints > 1)

export function createPushBrowser(
	window: (Window & typeof globalThis) | undefined,
	/** Vite serves the worker unbundled during development. */
	workerType: WorkerType = 'classic',
	/** Others wait for `exclusive` work, so a silent push service must not hold it. */
	subscribeMs = 20_000,
	/** Longer than any work's own limits together, so it ends only what is stuck. */
	exclusiveMs = 90_000,
): PushBrowser {
	const memory = pushMemory(window?.caches)
	const held = async () => {
		const container = window?.navigator.serviceWorker
		const registration = await container?.getRegistration()
		return (await registration?.pushManager?.getSubscription()) ?? null
	}
	const end = async () => {
		await (await held())?.unsubscribe()
	}
	const subscribe = async (publicKey: string) => {
		if (!window) throw new Error('no window')
		const container = window.navigator.serviceWorker
		await container.register(SERVICE_WORKER_URL, { type: workerType })
		const { pushManager } = await container.ready
		const key = keyBytes(publicKey)
		const before = await pushManager.getSubscription()
		if (
			before &&
			!isDead(before) &&
			sameBytes(before.options.applicationServerKey, key)
		)
			return registrationOf(before)
		// A browser keeps one subscription; another key is refused beside it.
		await before?.unsubscribe()
		return registrationOf(
			await pushManager.subscribe({
				userVisibleOnly: true,
				applicationServerKey: key,
			}),
		)
	}
	return {
		support() {
			if (!window) return 'unsupported'
			if (
				window.navigator.serviceWorker &&
				'PushManager' in window &&
				'Notification' in window
			)
				return 'ready'
			const installed =
				'standalone' in window.navigator && window.navigator.standalone === true
			return isAppleMobile(window.navigator) && !installed
				? 'install'
				: 'unsupported'
		},
		permission: () => window?.Notification?.permission ?? 'default',
		requestPermission: async () =>
			(await window?.Notification?.requestPermission()) ?? 'denied',
		onPermissionChange(listener) {
			const controller = new AbortController()
			void window?.navigator.permissions
				?.query({ name: 'notifications' })
				.then((status) =>
					status.addEventListener('change', listener, {
						signal: controller.signal,
					}),
				)
				.catch(() => {})
			return () => controller.abort()
		},
		async current() {
			const subscription = await held()
			return subscription && registrationOf(subscription)
		},
		subscribe: (publicKey) =>
			atMost(subscribeMs, subscribe(publicKey), () => {
				throw new Error('the push service did not answer')
			}),
		end,
		async unsubscribe() {
			await memory.clear()
			await end()
		},
		remembered: async () => (await memory.read()).remembered,
		recall: memory.read,
		remember: memory.write,
		idle: async () =>
			(await window?.navigator.locks?.request(
				PUSH_LOCK,
				{ ifAvailable: true },
				async (lock) => lock !== null,
			)) ?? true,
		exclusive: async (work) => {
			const limited = () =>
				atMost(exclusiveMs, work(), () => {
					throw new Error('push work took too long')
				})
			return window?.navigator.locks
				? window.navigator.locks.request(PUSH_LOCK, limited)
				: limited()
		},
	}
}

export const pushBrowser = createPushBrowser(
	typeof window === 'undefined' ? undefined : window,
	import.meta.env?.DEV ? 'module' : 'classic',
)

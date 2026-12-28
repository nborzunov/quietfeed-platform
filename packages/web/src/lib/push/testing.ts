import type { PushDeviceView, PushRegistration } from '../api.ts'
import type { PushBrowser, PushSupport, Remembered } from './browser.ts'

/** A browser for tests: what it was asked, and the subscription it holds. */
export function fakeBrowser(
	options: {
		support?: PushSupport
		permission?: NotificationPermission
		/** What the person answers when asked. */
		answer?: NotificationPermission
		holds?: string
		/** What the API last confirmed for this browser. */
		remembers?: Remembered
		/** Its storage can't be read. */
		storageFails?: boolean
		/** The push service refuses. */
		fails?: boolean
		/** Subscribing gives this endpoint, also when one is held (another key). */
		subscribesTo?: string
	} = {},
) {
	const calls: string[] = []
	let held = options.holds ?? null
	let remembered = options.remembers ?? null
	let permission = options.permission ?? 'default'
	let changed = () => {}
	const registration = (endpoint: string): PushRegistration => ({
		endpoint,
		keys: { p256dh: 'p', auth: 'a' },
	})
	const browser: PushBrowser = {
		support: () => options.support ?? 'ready',
		permission: () => permission,
		async requestPermission() {
			calls.push('ask')
			if (permission === 'default') permission = options.answer ?? 'granted'
			return permission
		},
		onPermissionChange(listener) {
			changed = listener
			return () => (changed = () => {})
		},
		current: async () => (held ? registration(held) : null),
		async subscribe(publicKey) {
			calls.push(`subscribe:${publicKey}`)
			if (options.fails) throw new Error('push service unreachable')
			held = options.subscribesTo ?? held ?? 'https://push.test/here'
			return registration(held)
		},
		async end() {
			calls.push('unsubscribe')
			held = null
		},
		async unsubscribe() {
			calls.push('unsubscribe')
			held = null
			remembered = null
		},
		remembered: async () => (options.storageFails ? null : remembered),
		recall: async () => ({
			failed: options.storageFails ?? false,
			remembered: options.storageFails ? null : remembered,
		}),
		remember: async (next) => {
			remembered = next
		},
		exclusive: (work) => work(),
		idle: async () => true,
	}
	return {
		browser,
		calls,
		held: () => held,
		remembered: () => remembered,
		setPermission(next: NotificationPermission) {
			permission = next
			changed()
		},
	}
}

export const device = (
	deviceId: string,
	endpoint = `https://push.test/${deviceId}`,
): PushDeviceView => ({
	deviceId,
	endpoint,
	browser: null,
	os: null,
	createdAt: '2026-11-19T09:00:00.000Z',
})

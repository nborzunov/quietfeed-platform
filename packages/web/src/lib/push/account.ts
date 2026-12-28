import * as api from '../api.ts'
import { pushBrowser, type PushBrowser } from './browser.ts'

/** Signing out never waits longer than this for the browser's push address. */
const WAIT_MS = 1000

/** Signs out, and stops this browser's push notifications for the account. */
export async function signOutHere({
	browser = pushBrowser,
	signOut = api.signOut,
	waitMs = WAIT_MS,
}: {
	browser?: PushBrowser
	signOut?: typeof api.signOut
	waitMs?: number
} = {}): Promise<{ ok: true }> {
	const held = await Promise.race([
		browser.current().catch(() => null),
		new Promise<null>((resolve) => setTimeout(() => resolve(null), waitMs)),
	])
	const answer = await signOut(fetch, held?.endpoint ?? null)
	if (held) await forgetPush(browser)
	return answer
}

/** Drops this browser's subscription; the API already forgot it (or the account is gone). */
export async function forgetPush(browser: PushBrowser = pushBrowser) {
	await browser.exclusive(() => browser.unsubscribe()).catch(() => {})
}

/**
 * On opening the app signed in: drops a subscription this account doesn't have.
 * It is another account's (whose session ended here without signing out), or
 * was removed in another browser's Settings.
 */
export async function settlePush({
	browser = pushBrowser,
	list = () => api.listPushDevices(),
	register = (registration) => api.registerPushDevice(registration),
}: {
	browser?: PushBrowser
	list?: () => Promise<api.PushDevices>
	register?: (registration: api.PushRegistration) => Promise<unknown>
} = {}) {
	try {
		if (!(await browser.current())) return
		await browser.exclusive(async () => {
			const held = await browser.current()
			if (!held) return
			const { publicKey, devices } = await list()
			if (!publicKey) return
			if (!devices.some((device) => device.endpoint === held.endpoint))
				return browser.unsubscribe()
			// The server's key may be new; the browser then subscribes again.
			const kept = await browser.subscribe(publicKey)
			if (kept.endpoint !== held.endpoint) await register(kept)
		})
	} catch {
		/* The next start checks again. */
	}
}

import * as api from '../api.ts'
import { pushBrowser, type PushBrowser } from './browser.ts'

/** Signing out never waits longer than this for the browser, before or after. */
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
	const atMost = <T>(work: Promise<T>) =>
		Promise.race([
			work,
			new Promise<null>((resolve) => setTimeout(() => resolve(null), waitMs)),
		])
	const held = await atMost(browser.current().catch(() => null))
	const answer = await signOut(fetch, held?.endpoint ?? null)
	// Also when the address wasn't read in time: the subscription must end here,
	// and its push service then tells the API that the browser is gone.
	await atMost(forgetPush(browser))
	return answer
}

/** Drops this browser's subscription; the API already forgot it (or the account is gone). */
export async function forgetPush(browser: PushBrowser = pushBrowser) {
	await browser.exclusive(() => browser.unsubscribe()).catch(() => {})
}

/**
 * On opening the app signed in: makes this browser's subscription agree with
 * the account. One the account doesn't have is dropped: it is another account's
 * (whose session ended here without signing out), or was removed in another
 * browser's Settings. One the browser or a new server key replaced is
 * registered in place of the old one, also when an earlier try failed half-way,
 * as long as the account still lists the old one.
 */
export async function settlePush(
	accountId: string,
	{
		browser = pushBrowser,
		list = () => api.listPushDevices(),
		register = (registration) => api.registerPushDevice(registration),
		remove = (deviceId) => api.removePushDevice(deviceId),
	}: {
		browser?: PushBrowser
		list?: () => Promise<api.PushDevices>
		register?: (registration: api.PushRegistration) => Promise<unknown>
		remove?: (deviceId: string) => Promise<unknown>
	} = {},
) {
	const nothingToDo = async () => {
		if (await browser.current()) return false
		return !(await browser.remembered()) || browser.permission() !== 'granted'
	}
	try {
		if (await nothingToDo()) return
		await browser.exclusive(async () => {
			const held = await browser.current()
			const remembered = await browser.remembered()
			const { publicKey, devices } = await list()
			if (!publicKey) return
			const listed = (endpoint: string | undefined) =>
				devices.find((device) => device.endpoint === endpoint)
			const old =
				listed(held?.endpoint) ??
				(remembered?.accountId === accountId
					? listed(remembered.endpoint)
					: undefined)
			if (!old) return browser.unsubscribe()
			// The server's key may be new; the browser then subscribes again.
			const next = await browser.subscribe(publicKey)
			if (!listed(next.endpoint)) await register(next)
			await browser.remember({ accountId, endpoint: next.endpoint })
			if (old.endpoint !== next.endpoint) await remove(old.deviceId)
		})
	} catch {
		/* The next start checks again. */
	}
}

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
 * registered, also when an earlier try failed half-way.
 */
export async function settlePush(
	accountId: string,
	{
		browser = pushBrowser,
		list = () => api.listPushDevices(),
		register = (registration) => api.registerPushDevice(registration),
	}: {
		browser?: PushBrowser
		list?: () => Promise<api.PushDevices>
		register?: (registration: api.PushRegistration) => Promise<unknown>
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
			const has = (endpoint: string | undefined) =>
				devices.some((device) => device.endpoint === endpoint)
			const known = remembered?.accountId === accountId ? remembered : null
			const replaced = known !== null && known.endpoint !== held?.endpoint
			const keep = held
				? has(held.endpoint) || replaced
				: replaced && has(known.endpoint)
			if (!keep) return browser.unsubscribe()
			// The server's key may be new; the browser then subscribes again.
			const { endpoint, keys } = await browser.subscribe(publicKey)
			if (!has(endpoint)) await register({ endpoint, keys })
			await browser.remember({ accountId, endpoint })
		})
	} catch {
		/* The next start checks again. */
	}
}

import * as api from '../api.ts'
import { pushBrowser, type PushBrowser } from './browser.ts'
import { atMost, fetchWithin, REQUEST_MS } from './time.ts'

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
	const orNull = <T>(work: Promise<T>) => atMost(waitMs, work, () => null)
	const held = await orNull(browser.current().catch(() => null))
	const answer = await signOut(fetch, held?.endpoint ?? null)
	// Also when the address wasn't read in time: the subscription must end here,
	// and its push service then tells the API that the browser is gone.
	await orNull(forgetPush(browser))
	return answer
}

/** Drops this browser's subscription; the API already forgot it (or the account is gone). */
export async function forgetPush(browser: PushBrowser = pushBrowser) {
	await browser.exclusive(() => browser.unsubscribe()).catch(() => {})
}

/** Aborted when the signed-in account's session ends here. */
let session = new AbortController()

/** The app opened, or an account signed in; returns what ends its push work. */
export function startPushSession(
	accountId: string,
	options: Parameters<typeof settlePush>[1] = {},
): () => void {
	// Settings, opened directly, may have started its work a moment before.
	if (session.signal.aborted) session = new AbortController()
	const mine = session
	void settlePush(accountId, options)
	return () => mine.abort()
}

/**
 * On opening the app signed in: makes this browser's subscription agree with
 * the account. One the account doesn't have is dropped: it is another account's
 * (whose session ended here without signing out), or was removed in another
 * browser's Settings. One the browser or a new server key replaced is
 * registered in place of the old one, also when an earlier try failed half-way,
 * as long as the account still lists the old one or knows its push service
 * gave up on it.
 */
export async function settlePush(
	accountId: string,
	{
		signal = session.signal,
		browser = pushBrowser,
		list = () => api.listPushDevices(fetchWithin(REQUEST_MS)),
		register = (registration) =>
			api.registerPushDevice(registration, fetchWithin(REQUEST_MS)),
		remove = (deviceId) =>
			api.removePushDevice(deviceId, fetchWithin(REQUEST_MS)),
	}: {
		/** Aborted when the account is no longer signed in here. */
		signal?: AbortSignal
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
			const { failed, remembered } = await browser.recall()
			signal.throwIfAborted()
			const { publicKey, devices, gone = [] } = await list()
			signal.throwIfAborted()
			if (!publicKey) return
			const at = (known: typeof gone, endpoint: string | undefined) =>
				known.find((device) => device.endpoint === endpoint)
			const known = [...devices, ...gone]
			const old =
				at(known, held?.endpoint) ??
				(remembered?.accountId === accountId
					? at(known, remembered.endpoint)
					: undefined)
			if (!old) {
				// With unreadable storage it can't be told whose this is, so nothing may
				// arrive here; what is remembered brings Push back on a later start.
				return failed ? browser.end() : browser.unsubscribe()
			}
			if (held && at(gone, held.endpoint)) {
				await browser.remember({ accountId, endpoint: held.endpoint })
				await browser.end()
			}
			// The server's key may be new; the browser then subscribes again.
			const next = await browser.subscribe(publicKey)
			signal.throwIfAborted()
			if (!at(devices, next.endpoint)) await register(next)
			await browser.remember({ accountId, endpoint: next.endpoint })
			if (old.endpoint !== next.endpoint) await remove(old.deviceId)
		})
	} catch {
		/* The next start checks again. */
	}
}

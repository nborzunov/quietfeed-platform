/** The push address the API last confirmed for this browser, and whose it is. */
export type Remembered = { accountId: string; endpoint: string }

const CACHE = 'push'
const KEY = '/push-registration'

export type Recalled = {
	/** Storage couldn't be read, so nothing is known. */
	failed: boolean
	remembered: Remembered | null
}

/**
 * Kept in Cache Storage, which the page and the service worker share. It tells
 * a subscription the browser replaced (register the new one) from one that is
 * another account's or was removed elsewhere (drop it). Writing is best
 * effort: when storage fails, the subscription still works.
 */
export function pushMemory(caches: CacheStorage | undefined) {
	return {
		async read(): Promise<Recalled> {
			try {
				const answer = await (await caches?.open(CACHE))?.match(KEY)
				const remembered = answer ? ((await answer.json()) as Remembered) : null
				return { failed: false, remembered }
			} catch {
				return { failed: true, remembered: null }
			}
		},
		async write(remembered: Remembered) {
			try {
				const cache = await caches?.open(CACHE)
				await cache?.put(KEY, new Response(JSON.stringify(remembered)))
			} catch {
				/* Best effort, see above. */
			}
		},
		async clear() {
			try {
				await caches?.delete(CACHE)
			} catch {
				/* Best effort, see above. */
			}
		},
	}
}

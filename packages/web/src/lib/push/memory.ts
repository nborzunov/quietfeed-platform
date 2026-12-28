/** The push address the API last confirmed for this browser, and whose it is. */
export type Remembered = { accountId: string; endpoint: string }

const CACHE = 'push'
const KEY = '/push-registration'

/**
 * Kept in Cache Storage, which the page and the service worker share. It tells
 * a subscription the browser replaced (register the new one) from one that is
 * another account's or was removed elsewhere (drop it). Best effort: when
 * storage fails nothing is remembered, and the subscription still works.
 */
export function pushMemory(caches: CacheStorage | undefined) {
	return {
		async read(): Promise<Remembered | null> {
			try {
				const answer = await (await caches?.open(CACHE))?.match(KEY)
				return answer ? ((await answer.json()) as Remembered) : null
			} catch {
				return null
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

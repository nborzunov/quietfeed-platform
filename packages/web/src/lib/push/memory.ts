/** The push address the API last confirmed for this browser, and whose it is. */
export type Remembered = { accountId: string; endpoint: string }

const CACHE = 'push'
const KEY = '/push-registration'

/**
 * Kept in Cache Storage, which the page and the service worker share. It tells
 * a subscription the browser replaced (register the new one) from one that is
 * another account's or was removed elsewhere (drop it).
 */
export function pushMemory(caches: CacheStorage | undefined) {
	return {
		async read(): Promise<Remembered | null> {
			const answer = await (await caches?.open(CACHE))?.match(KEY)
			return answer ? ((await answer.json()) as Remembered) : null
		},
		async write(remembered: Remembered) {
			await (
				await caches?.open(CACHE)
			)?.put(KEY, new Response(JSON.stringify(remembered)))
		},
		async clear() {
			await caches?.delete(CACHE)
		},
	}
}

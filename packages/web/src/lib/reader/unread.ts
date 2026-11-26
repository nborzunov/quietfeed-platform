import { writable } from 'svelte/store'
import * as api from '../api.ts'

type Options = {
	fetchTotal?: (userId: string) => Promise<number>
}

/**
 * Unread Posts across active Subscriptions. Loaded on start and by `refresh()`
 * after read/unread actions. It has no poller of its own: while the live stream
 * is up `unread.changed` arrives through `set()`, and while it is down the
 * shared polling and focus fallback (`createReaderLive`'s `onRefetch`) calls
 * `refresh()`.
 */
export function createUnreadTotal(options: Options = {}) {
	const fetchTotal = options.fetchTotal ?? ((id) => api.getUnreadTotal(id))
	const total = writable(0)
	let userId: string | undefined
	let revision = 0

	async function refresh() {
		const id = userId
		if (!id) return
		const mine = ++revision
		try {
			const next = await fetchTotal(id)
			if (mine === revision && id === userId) total.set(next)
		} catch {
			/* Keep the last known count; the next refetch retries. */
		}
	}
	function stop() {
		revision += 1
		userId = undefined
		total.set(0)
	}
	function start(id: string) {
		if (id === userId) return
		stop()
		userId = id
		void refresh()
	}
	return {
		subscribe: total.subscribe,
		start,
		stop,
		refresh,
		/** Apply a count pushed from elsewhere (e.g. `unread.changed`), superseding in-flight fetches. */
		set(next: number) {
			if (!userId) return
			revision += 1
			total.set(Math.max(0, Math.floor(next)))
		},
	}
}

export const unreadTotal = createUnreadTotal()

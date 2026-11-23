import { writable } from 'svelte/store'
import * as api from '../api.ts'

export const UNREAD_POLL_MS = 60_000

type Options = {
	fetchTotal?: (userId: string) => Promise<number>
	pollMs?: number
	/** Source of focus and visibility events; defaults to the browser window. */
	target?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>
	visible?: () => boolean
}

/**
 * Unread Posts across active Subscriptions. Updated on start, by `refresh()`
 * after read/unread actions, every minute, and when the window regains focus.
 * `set()` is the entry point for a realtime `unread.changed` handler.
 */
export function createUnreadTotal(options: Options = {}) {
	const fetchTotal = options.fetchTotal ?? ((id) => api.getUnreadTotal(id))
	const pollMs = options.pollMs ?? UNREAD_POLL_MS
	const target =
		options.target ?? (typeof window === 'undefined' ? undefined : window)
	const visible =
		options.visible ??
		(() => typeof document === 'undefined' || !document.hidden)
	const total = writable(0)
	let userId: string | undefined
	let timer: ReturnType<typeof setInterval> | undefined
	let revision = 0

	async function refresh() {
		const id = userId
		if (!id) return
		const mine = ++revision
		try {
			const next = await fetchTotal(id)
			if (mine === revision && id === userId) total.set(next)
		} catch {
			/* Keep the last known count; the next tick retries. */
		}
	}
	const onWake = () => {
		if (visible()) void refresh()
	}
	function stop() {
		revision += 1
		userId = undefined
		clearInterval(timer)
		timer = undefined
		target?.removeEventListener('focus', onWake)
		target?.removeEventListener('visibilitychange', onWake)
		total.set(0)
	}
	function start(id: string) {
		if (id === userId) return
		stop()
		userId = id
		timer = setInterval(onWake, pollMs)
		target?.addEventListener('focus', onWake)
		target?.addEventListener('visibilitychange', onWake)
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

import { writable } from 'svelte/store'
import type { AccountState } from '../api.ts'

/** Waits between automatic retries: 2s, 5s, 10s, 20s, then every 30s. */
const DELAYS_MS = [2000, 5000, 10000, 20000, 30000]

/** The wait before retry `attempt` (from 0), at least as long as the API asked. */
export function reconnectDelayMs(
	attempt: number,
	retryAfterSeconds?: number,
): number {
	const backoff = DELAYS_MS[Math.min(attempt, DELAYS_MS.length - 1)]!
	if (retryAfterSeconds === undefined) return backoff
	return Math.max(backoff, retryAfterSeconds * 1000)
}

type Timer = unknown

/**
 * While the app shell can't read the account (`connection` is set), retries by
 * itself with backoff until it can. `now` retries at once (Try again) and
 * restarts the backoff; `nudge` does the same on focus or back online, unless
 * the API asked to wait (429). A failed read keeps the loop going. `busy` is true while a retry runs.
 */
export function createReconnect(deps: {
	/** Reads the account again (the shell's `invalidateAll`). */
	reload: () => Promise<void>
	/** The account state after the last read. */
	state: () => AccountState
	setTimer?: (run: () => void, ms: number) => Timer
	clearTimer?: (timer: Timer) => void
}) {
	const setTimer = deps.setTimer ?? ((run, ms) => setTimeout(run, ms))
	const clearTimer =
		deps.clearTimer ??
		((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>))
	const status = writable({ busy: false })
	let running = false
	let busy = false
	let attempt = 0
	let timer: Timer | undefined

	function cancel() {
		if (timer !== undefined) clearTimer(timer)
		timer = undefined
	}

	/** Schedules the next retry while the account still can't be read. */
	function schedule() {
		cancel()
		const { connection, retryAfterSeconds } = deps.state()
		if (!running || !connection) {
			attempt = 0
			return
		}
		timer = setTimer(
			() => void retry(),
			reconnectDelayMs(attempt++, retryAfterSeconds),
		)
	}

	async function retry() {
		if (!running || busy) return
		cancel()
		busy = true
		status.set({ busy })
		try {
			await deps.reload()
		} catch {
			// The read itself failed (e.g. the navigation was interrupted): keep trying.
		} finally {
			busy = false
			status.set({ busy })
		}
		schedule()
	}

	return {
		subscribe: status.subscribe,
		start() {
			running = true
			attempt = 0
			schedule()
		},
		/** Retry now and start the backoff over. */
		now() {
			attempt = 0
			return retry()
		},
		/**
		 * The window regained focus or the browser is back online: retry at once,
		 * except while the API asked to wait (429); its scheduled retry stands.
		 */
		nudge() {
			if (deps.state().connection === 'rate-limited') return Promise.resolve()
			attempt = 0
			return retry()
		},
		stop() {
			running = false
			attempt = 0
			cancel()
		},
	}
}

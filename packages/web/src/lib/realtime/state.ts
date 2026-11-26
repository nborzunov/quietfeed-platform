import { writable } from 'svelte/store'
import { apiUrl } from '#lib/api.ts'
import {
	REALTIME_EVENT_NAMES,
	type ReadyMessage,
	type RealtimeEventName,
	type RealtimeEvents,
} from './events.ts'

/**
 * `idle`: nobody holds the stream. `connecting`: first attempt in progress.
 * `live`: events arrive. `down`: the stream failed; consumers are polled and a
 * reconnect is scheduled.
 */
export type RealtimeStatus = 'idle' | 'connecting' | 'live' | 'down'

export type RealtimeState = {
	status: RealtimeStatus
	/** Failed attempts since the stream was last live. */
	failures: number
}

/** The part of `EventSource` the store uses. */
export interface EventSourceLike {
	addEventListener(type: string, listener: (event: MessageEvent) => void): void
	onerror: ((event: Event) => void) | null
	close(): void
}

export interface RealtimeTimers {
	setTimeout(handler: () => void, ms: number): unknown
	clearTimeout(id: unknown): void
	setInterval(handler: () => void, ms: number): unknown
	clearInterval(id: unknown): void
}

export type RealtimeOptions = {
	url?: string
	open?: (url: string) => EventSourceLike
	/** Calls `handler` when the page regains focus or becomes visible. */
	onFocus?: (handler: () => void) => () => void
	timers?: RealtimeTimers
	random?: () => number
	now?: () => number
	/** Fallback polling interval while the stream is down. */
	pollMs?: number
	reconnect?: { initialMs: number; maxMs: number }
}

/** `GET /events` behind the web client's `/api` prefix. */
export const REALTIME_URL = apiUrl('/events')
export const POLL_MS = 60_000
const RECONNECT = { initialMs: 1_000, maxMs: 30_000 }
/** Heartbeat interval assumed until the server's `ready` frame says otherwise. */
const DEFAULT_HEARTBEAT_MS = 25_000
/** Extra slack before a silent stream counts as dead. */
const STALL_GRACE_MS = 5_000
/** Focus and visibility events often fire together; one refetch covers both. */
const FOCUS_DEDUPE_MS = 1_000

type Handler = (payload: never) => void

/**
 * Live updates from `GET /events`, independent of rendering. Containers hold
 * the stream with `connect()`, listen with the typed `on(name, handler)`, and
 * register a refetch with `onRefetch` for everything the stream cannot vouch
 * for: it runs every 60 s and on focus while the stream is down, and once when
 * the stream recovers (events published meanwhile are not replayed).
 */
export function createRealtime(options: RealtimeOptions = {}) {
	const url = options.url ?? REALTIME_URL
	const open = options.open ?? openEventSource
	const onFocus = options.onFocus ?? browserFocus
	const timers = options.timers ?? globalTimers
	const random = options.random ?? Math.random
	const now = options.now ?? Date.now
	const pollMs = options.pollMs ?? POLL_MS
	const reconnect = options.reconnect ?? RECONNECT

	const state = writable<RealtimeState>({ status: 'idle', failures: 0 })
	let current: RealtimeState = { status: 'idle', failures: 0 }
	state.subscribe((value) => {
		current = value
	})

	const handlers = new Map<RealtimeEventName, Set<Handler>>()
	const refetchers = new Set<() => unknown>()
	let holders = 0
	let source: EventSourceLike | undefined
	let lastEventId: string | undefined
	let heartbeatMs = DEFAULT_HEARTBEAT_MS
	let dropped = false
	let reconnectTimer: unknown
	let pollTimer: unknown
	let stallTimer: unknown
	let stopFocus: (() => void) | undefined
	let focusedAt = -Infinity

	function set(status: RealtimeStatus, failures = current.failures) {
		state.set({ status, failures })
	}

	function refetch() {
		for (const handler of [...refetchers]) {
			try {
				void Promise.resolve(handler()).catch(report)
			} catch (error) {
				report(error)
			}
		}
	}

	function dispatch(name: RealtimeEventName, event: MessageEvent) {
		if (event.lastEventId) lastEventId = event.lastEventId
		watchStall()
		let payload: unknown
		try {
			payload = JSON.parse(event.data)
		} catch {
			return
		}
		for (const handler of [...(handlers.get(name) ?? [])]) {
			try {
				handler(payload as never)
			} catch (error) {
				report(error)
			}
		}
	}

	function connectNow() {
		timers.clearTimeout(reconnectTimer)
		reconnectTimer = undefined
		closeSource()
		if (current.status !== 'down') set('connecting')
		const query = lastEventId
			? `?lastEventId=${encodeURIComponent(lastEventId)}`
			: ''
		const next = open(`${url}${query}`)
		source = next
		next.onerror = () => {
			if (source === next) drop()
		}
		next.addEventListener('ready', (event) => {
			if (source !== next) return
			let ready: Partial<ReadyMessage> = {}
			try {
				ready = JSON.parse(event.data)
			} catch {
				// Keep the defaults.
			}
			heartbeatMs = ready.heartbeatMs ?? DEFAULT_HEARTBEAT_MS
			const resync = dropped || ready.resync === true
			dropped = false
			stopPolling()
			set('live', 0)
			watchStall()
			if (resync) refetch()
		})
		next.addEventListener('heartbeat', () => {
			if (source === next) watchStall()
		})
		for (const name of REALTIME_EVENT_NAMES)
			next.addEventListener(name, (event) => {
				if (source === next) dispatch(name, event)
			})
		watchStall()
	}

	/** The stream failed or went silent: poll, and try again with backoff. */
	function drop() {
		closeSource()
		dropped = true
		const failures = current.failures + 1
		set('down', failures)
		startPolling()
		const base = Math.min(
			reconnect.maxMs,
			reconnect.initialMs * 2 ** (failures - 1),
		)
		// Jitter spreads reconnects when an instance restarts.
		const delay = Math.round(base * (0.5 + random() / 2))
		reconnectTimer = timers.setTimeout(connectNow, delay)
	}

	function watchStall() {
		timers.clearTimeout(stallTimer)
		stallTimer = timers.setTimeout(drop, heartbeatMs * 2 + STALL_GRACE_MS)
	}

	function startPolling() {
		if (pollTimer !== undefined) return
		pollTimer = timers.setInterval(refetch, pollMs)
	}

	function stopPolling() {
		timers.clearInterval(pollTimer)
		pollTimer = undefined
	}

	function closeSource() {
		timers.clearTimeout(stallTimer)
		stallTimer = undefined
		if (!source) return
		source.onerror = null
		source.close()
		source = undefined
	}

	function focused() {
		if (current.status !== 'down') return
		if (now() - focusedAt < FOCUS_DEDUPE_MS) return
		focusedAt = now()
		refetch()
		// Try at once instead of waiting out the backoff, unless an attempt is open.
		if (!source) connectNow()
	}

	function start() {
		dropped = false
		set('connecting', 0)
		stopFocus = onFocus(focused)
		connectNow()
	}

	function stop() {
		closeSource()
		timers.clearTimeout(reconnectTimer)
		reconnectTimer = undefined
		stopPolling()
		stopFocus?.()
		stopFocus = undefined
		lastEventId = undefined
		set('idle', 0)
	}

	return {
		subscribe: state.subscribe,
		/** Holds the stream open; it closes when every holder released it. */
		connect(): () => void {
			holders += 1
			if (holders === 1) start()
			let released = false
			return () => {
				if (released) return
				released = true
				holders -= 1
				if (holders === 0) stop()
			}
		},
		/** Typed listener for one live event. */
		on<N extends RealtimeEventName>(
			name: N,
			handler: (payload: RealtimeEvents[N]) => void,
		): () => void {
			let listeners = handlers.get(name)
			if (!listeners) {
				listeners = new Set()
				handlers.set(name, listeners)
			}
			const entry = handler as Handler
			listeners.add(entry)
			return () => {
				listeners.delete(entry)
			}
		},
		/** Reloads state the stream may have missed; see the module description. */
		onRefetch(handler: () => unknown): () => void {
			refetchers.add(handler)
			return () => {
				refetchers.delete(handler)
			}
		},
	}
}

export type Realtime = ReturnType<typeof createRealtime>

let shared: Realtime | undefined

/** One stream per page, shared by every container. */
export function sharedRealtime(): Realtime {
	shared ??= createRealtime()
	return shared
}

function openEventSource(url: string): EventSourceLike {
	return new EventSource(url, { withCredentials: true })
}

function browserFocus(handler: () => void): () => void {
	if (typeof window === 'undefined') return () => {}
	const onVisibility = () => {
		if (document.visibilityState === 'visible') handler()
	}
	window.addEventListener('focus', handler)
	document.addEventListener('visibilitychange', onVisibility)
	return () => {
		window.removeEventListener('focus', handler)
		document.removeEventListener('visibilitychange', onVisibility)
	}
}

const globalTimers: RealtimeTimers = {
	setTimeout: (handler, ms) => globalThis.setTimeout(handler, ms),
	clearTimeout: (id) =>
		globalThis.clearTimeout(id as ReturnType<typeof setTimeout>),
	setInterval: (handler, ms) => globalThis.setInterval(handler, ms),
	clearInterval: (id) =>
		globalThis.clearInterval(id as ReturnType<typeof setInterval>),
}

/** Surfaces a consumer's error without stopping the other consumers. */
function report(error: unknown) {
	if (typeof globalThis.reportError === 'function')
		globalThis.reportError(error)
	else console.error(error)
}

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import type { RealtimeEvents } from './events.ts'
import {
	createRealtime,
	type EventSourceLike,
	type RealtimeTimers,
} from './state.ts'

class FakeSource implements EventSourceLike {
	onerror: ((event: Event) => void) | null = null
	closed = false
	listeners = new Map<string, ((event: MessageEvent) => void)[]>()
	readonly url: string
	constructor(url: string) {
		this.url = url
	}
	addEventListener(type: string, listener: (event: MessageEvent) => void) {
		this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
	}
	close() {
		this.closed = true
	}
	emit(type: string, data: unknown, lastEventId = '') {
		const event = { data: JSON.stringify(data), lastEventId } as MessageEvent
		for (const listener of this.listeners.get(type) ?? []) listener(event)
	}
	ready(resync = false, heartbeatMs = 25_000) {
		this.emit('ready', { resync, heartbeatMs })
	}
	fail() {
		this.onerror?.({} as Event)
	}
}

/** Manual clock: timers run only when the test advances time. */
class FakeClock implements RealtimeTimers {
	now = 0
	#next = 1
	#timers = new Map<
		number,
		{ at: number; handler: () => void; every?: number }
	>()
	setTimeout(handler: () => void, ms: number) {
		const id = this.#next++
		this.#timers.set(id, { at: this.now + ms, handler })
		return id
	}
	setInterval(handler: () => void, ms: number) {
		const id = this.#next++
		this.#timers.set(id, { at: this.now + ms, handler, every: ms })
		return id
	}
	clearTimeout(id: unknown) {
		this.#timers.delete(id as number)
	}
	clearInterval(id: unknown) {
		this.#timers.delete(id as number)
	}
	advance(ms: number) {
		const end = this.now + ms
		for (;;) {
			const due = [...this.#timers.entries()]
				.filter(([, timer]) => timer.at <= end)
				.sort((a, b) => a[1].at - b[1].at)[0]
			if (!due) break
			const [id, timer] = due
			this.now = timer.at
			if (timer.every) timer.at += timer.every
			else this.#timers.delete(id)
			timer.handler()
		}
		this.now = end
	}
}

function setup() {
	const clock = new FakeClock()
	const sources: FakeSource[] = []
	let focus: (() => void) | undefined
	const realtime = createRealtime({
		open: (url) => {
			const source = new FakeSource(url)
			sources.push(source)
			return source
		},
		onFocus: (handler) => {
			focus = handler
			return () => {
				focus = undefined
			}
		},
		timers: clock,
		random: () => 1,
		now: () => clock.now,
	})
	let refetches = 0
	realtime.onRefetch(() => {
		refetches += 1
	})
	return {
		realtime,
		clock,
		sources,
		latest: () => sources.at(-1)!,
		focus: () => focus?.(),
		refetches: () => refetches,
		status: () => get(realtime).status,
	}
}

test('typed handlers receive the payloads of their event only', () => {
	const { realtime, latest } = setup()
	const release = realtime.connect()
	latest().ready()

	const unread: RealtimeEvents['unread.changed'][] = []
	const off = realtime.on('unread.changed', (payload) => unread.push(payload))
	const refreshed: string[] = []
	realtime.on('source.refreshState', (payload) =>
		refreshed.push(payload.status),
	)

	const payload = {
		userId: 'u1',
		kind: 'notifications',
		unreadCount: 2,
	} as const
	latest().emit('unread.changed', payload, 'a-1')
	latest().emit('source.refreshState', {
		rssLink: 'https://a.example/rss',
		status: 'succeeded',
		refresh: {},
	})
	off()
	latest().emit('unread.changed', payload, 'a-2')

	assert.deepEqual(unread, [payload])
	assert.deepEqual(refreshed, ['succeeded'])
	release()
})

test('a failing handler does not stop the others', () => {
	const { realtime, latest } = setup()
	realtime.connect()
	latest().ready()
	const original = globalThis.reportError
	const reported: unknown[] = []
	globalThis.reportError = (error) => reported.push(error)
	try {
		let received = 0
		realtime.on('posts.discovered', () => {
			throw new Error('boom')
		})
		realtime.on('posts.discovered', () => {
			received += 1
		})
		latest().emit('posts.discovered', {
			userId: 'u1',
			rssLink: 'https://a.example/rss',
			postIds: ['p1'],
		})
		assert.equal(received, 1)
		assert.equal(reported.length, 1)
	} finally {
		globalThis.reportError = original
	}
})

test('going live for the first time refetches what changed since the page loaded', () => {
	const { realtime, latest, refetches } = setup()
	realtime.connect()
	assert.equal(refetches(), 0, 'nothing to gain before events arrive')
	latest().ready()
	assert.equal(refetches(), 1)
	latest().emit('heartbeat', {})
	assert.equal(refetches(), 1)
})

test('stream drop → 60 s polling and refetch on focus → recovery with one refetch', () => {
	const { realtime, clock, sources, latest, focus, ...world } = setup()
	const { status } = world
	/** Refetches since the stream first went live. */
	const refetches = () => world.refetches() - 1
	realtime.connect()
	assert.equal(status(), 'connecting')
	latest().ready()
	assert.equal(status(), 'live')

	focus()
	assert.equal(refetches(), 0, 'focus while live does nothing')

	latest().emit('userPost.changed', {}, 'abc-4')
	latest().fail()
	assert.equal(status(), 'down')
	assert.equal(sources[0]!.closed, true)

	// Reconnect attempts keep failing for a while.
	clock.advance(1_000)
	assert.equal(sources.length, 2)
	assert.equal(latest().url, '/api/events?lastEventId=abc-4')
	latest().fail()
	clock.advance(2_000)
	latest().fail()
	clock.advance(4_000)
	latest().fail()
	assert.equal(refetches(), 0)

	clock.advance(60_000 - 7_000)
	assert.equal(refetches(), 1, 'polled after 60 s')
	assert.equal(status(), 'down')

	latest().fail()
	focus()
	assert.equal(refetches(), 2, 'refetched on focus')
	const attempts = sources.length
	assert.equal(attempts, 6, 'focus retried at once')
	focus()
	assert.equal(refetches(), 2, 'one attempt at a time')

	latest().ready()
	assert.equal(status(), 'live')
	assert.equal(get(realtime).failures, 0)
	assert.equal(refetches(), 3, 'recovery refetches what was missed')

	for (let i = 0; i < 6; i += 1) {
		clock.advance(25_000)
		latest().emit('heartbeat', {})
	}
	assert.equal(status(), 'live')
	assert.equal(refetches(), 3, 'polling stops once live')
})

test('reconnect delays back off exponentially up to the cap', () => {
	const { realtime, clock, sources, latest } = setup()
	realtime.connect()
	const delays: number[] = []
	for (let i = 0; i < 7; i += 1) {
		latest().fail()
		const before = sources.length
		let waited = 0
		while (sources.length === before) {
			clock.advance(500)
			waited += 500
		}
		delays.push(waited)
	}
	assert.deepEqual(delays, [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000])
})

test('a stream that goes silent past two heartbeats counts as dropped', () => {
	const { realtime, clock, latest, status } = setup()
	realtime.connect()
	latest().ready(false, 1_000)
	clock.advance(6_000)
	latest().emit('heartbeat', {})
	clock.advance(6_000)
	assert.equal(status(), 'live')
	clock.advance(1_500)
	assert.equal(status(), 'down')
})

test('a server-requested resync refetches even without a drop', () => {
	const { realtime, latest, refetches } = setup()
	realtime.connect()
	latest().ready(true)
	assert.equal(refetches(), 1)
})

test('the stream stays open while any holder remains', () => {
	const { realtime, sources, latest, status, clock, refetches } = setup()
	const first = realtime.connect()
	const second = realtime.connect()
	assert.equal(sources.length, 1)
	latest().ready()
	first()
	first()
	assert.equal(status(), 'live')
	second()
	assert.equal(status(), 'idle')
	assert.equal(sources[0]!.closed, true)
	clock.advance(600_000)
	assert.equal(sources.length, 1, 'no reconnect after release')
	assert.equal(refetches(), 1, 'only the one on going live')

	realtime.connect()
	assert.equal(sources.length, 2)
	assert.equal(latest().url, '/api/events', 'a fresh start does not resume')
})

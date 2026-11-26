import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import type { AccountState } from '../api.ts'
import { createReconnect, reconnectDelayMs } from './reconnect.ts'

test('retries back off 2s, 5s, 10s, 20s, then every 30s; a requested wait is respected', () => {
	assert.deepEqual(
		[0, 1, 2, 3, 4, 5, 9].map((attempt) => reconnectDelayMs(attempt)),
		[2000, 5000, 10000, 20000, 30000, 30000, 30000],
	)
	assert.equal(reconnectDelayMs(0, 45), 45000)
	assert.equal(reconnectDelayMs(3, 1), 20000)
})

/** A reconnect loop over a fake clock and an account that answers `answers` in turn. */
function setup(answers: AccountState['connection'][]) {
	const timers: Array<{ at: number; run: () => void }> = []
	let now = 0
	let reads = 0
	let state: AccountState = { account: null, connection: answers[0] ?? null }
	const loop = createReconnect({
		reload: async () => {
			reads++
			state = {
				account: null,
				connection: answers[Math.min(reads, answers.length - 1)] ?? null,
			}
		},
		state: () => state,
		setTimer: (run, ms) => {
			const timer = { at: now + ms, run }
			timers.push(timer)
			return timer
		},
		clearTimer: (timer) => {
			const index = timers.indexOf(timer as (typeof timers)[number])
			if (index >= 0) timers.splice(index, 1)
		},
	})
	/** Advances the clock to the next timer and runs it. */
	const tick = async () => {
		timers.sort((a, b) => a.at - b.at)
		const next = timers.shift()
		assert.ok(next, 'a retry is scheduled')
		now = next.at
		next.run()
		await new Promise((resolve) => setTimeout(resolve, 0))
		return now
	}
	return { loop, tick, reads: () => reads, timers, at: () => now }
}

test('while the account cannot be read, the shell retries by itself with backoff until it can', async () => {
	const t = setup(['unavailable', 'unavailable', 'unavailable', null])
	t.loop.start()
	assert.equal(await t.tick(), 2000)
	assert.equal(await t.tick(), 7000)
	assert.equal(await t.tick(), 17000)
	assert.equal(t.reads(), 3)
	assert.equal(t.timers.length, 0, 'answered: no more retries')
})

test('focus, coming back online or Try again retry at once and restart the backoff', async () => {
	const t = setup(['unreachable', 'unreachable', 'unreachable'])
	t.loop.start()
	await t.tick()
	await t.loop.now()
	assert.equal(t.reads(), 2)
	assert.equal(t.timers.length, 1)
	assert.equal(t.timers[0]!.at - t.at(), 2000, 'backoff restarts')
	assert.equal(get(t.loop).busy, false)
})

test('a requested wait (429) delays the next retry', async () => {
	let state: AccountState = {
		account: null,
		connection: 'rate-limited',
		retryAfterSeconds: 60,
	}
	const timers: number[] = []
	const loop = createReconnect({
		reload: async () => {
			state = { ...state }
		},
		state: () => state,
		setTimer: (_run, ms) => {
			timers.push(ms)
			return ms
		},
		clearTimer: () => {},
	})
	loop.start()
	assert.deepEqual(timers, [60000])
	loop.stop()
})

test('nothing is scheduled while the account reads fine, and stop cancels the retry', async () => {
	const fine = setup([null])
	fine.loop.start()
	assert.equal(fine.timers.length, 0)

	const down = setup(['unavailable'])
	down.loop.start()
	assert.equal(down.timers.length, 1)
	down.loop.stop()
	assert.equal(down.timers.length, 0)
	await down.loop.now()
	assert.equal(down.reads(), 0, 'a stopped loop does not read')
})

test('a failed reload keeps the retry loop going', async () => {
	const timers: Array<() => void> = []
	let reads = 0
	const loop = createReconnect({
		reload: async () => {
			reads++
			throw new Error('navigation failed')
		},
		state: () => ({ account: null, connection: 'unavailable' }),
		setTimer: (run) => {
			timers.push(run)
			return run
		},
		clearTimer: (timer) => {
			const index = timers.indexOf(timer as () => void)
			if (index >= 0) timers.splice(index, 1)
		},
	})
	loop.start()
	timers.shift()!()
	await new Promise((resolve) => setTimeout(resolve, 0))
	assert.equal(reads, 1)
	assert.equal(timers.length, 1, 'the next retry is scheduled')
	await loop.now()
	assert.equal(reads, 2)
	assert.equal(timers.length, 1)
	loop.stop()
})

test('focus and coming back online wait out a requested 429 wait', async () => {
	let reads = 0
	let connection: AccountState['connection'] = 'rate-limited'
	const loop = createReconnect({
		reload: async () => {
			reads++
		},
		state: () => ({ account: null, connection, retryAfterSeconds: 60 }),
		setTimer: (run) => run,
		clearTimer: () => {},
	})
	loop.start()
	await loop.nudge()
	assert.equal(reads, 0, 'no early retry while rate-limited')
	connection = 'unreachable'
	await loop.nudge()
	assert.equal(reads, 1, 'other faults retry at once')
	loop.stop()
})

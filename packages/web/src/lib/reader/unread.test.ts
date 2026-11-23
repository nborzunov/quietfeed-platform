import assert from 'node:assert/strict'
import { test, mock } from 'node:test'
import { get } from 'svelte/store'
import { createUnreadTotal } from './unread.ts'

function setup(initial = 3) {
	let value = initial
	let calls = 0
	const target = new EventTarget()
	const unread = createUnreadTotal({
		fetchTotal: async () => {
			calls += 1
			return value
		},
		target,
		pollMs: 60_000,
	})
	return {
		unread,
		target,
		calls: () => calls,
		change: (next: number) => (value = next),
	}
}
const tick = () => new Promise((resolve) => setImmediate(resolve))

test('loads on start and after refresh', async () => {
	const h = setup()
	h.unread.start('u1')
	await tick()
	assert.equal(get(h.unread), 3)
	h.change(2)
	await h.unread.refresh()
	assert.equal(get(h.unread), 2)
	h.unread.stop()
	assert.equal(get(h.unread), 0)
})

test('polls every minute and refetches on focus', async () => {
	mock.timers.enable({ apis: ['setInterval'] })
	try {
		const h = setup()
		h.unread.start('u1')
		await tick()
		assert.equal(h.calls(), 1)
		mock.timers.tick(60_000)
		await tick()
		assert.equal(h.calls(), 2)
		h.target.dispatchEvent(new Event('focus'))
		await tick()
		assert.equal(h.calls(), 3)
		h.unread.stop()
		h.target.dispatchEvent(new Event('focus'))
		mock.timers.tick(120_000)
		await tick()
		assert.equal(h.calls(), 3)
	} finally {
		mock.timers.reset()
	}
})

test('a pushed count wins over an older in-flight fetch', async () => {
	let release!: (n: number) => void
	const unread = createUnreadTotal({
		fetchTotal: () => new Promise<number>((r) => (release = r)),
		target: new EventTarget(),
	})
	unread.start('u1')
	unread.set(7)
	release(1)
	await tick()
	assert.equal(get(unread), 7)
	unread.stop()
})

test('a failed fetch keeps the last count', async () => {
	let fail = false
	const unread = createUnreadTotal({
		fetchTotal: async () => {
			if (fail) throw new Error('down')
			return 4
		},
		target: new EventTarget(),
	})
	unread.start('u1')
	await tick()
	fail = true
	await unread.refresh()
	assert.equal(get(unread), 4)
	unread.stop()
})

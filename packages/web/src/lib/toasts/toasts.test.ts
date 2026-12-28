import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import { messages as m } from '../i18n/en.ts'
import { createToasts, MAX_TOASTS, TOAST_MS, UNDO_TOAST_MS } from './toasts.ts'

function fakeClock() {
	let now = 0
	let next = 1
	const timers = new Map<number, { at: number; run: () => void }>()
	return {
		clock: {
			set: (run: () => void, ms: number) => {
				const id = next++
				timers.set(id, { at: now + ms, run })
				return id
			},
			clear: (id: unknown) => void timers.delete(id as number),
		},
		advance(ms: number) {
			now += ms
			for (const [id, timer] of [...timers])
				if (timer.at <= now) {
					timers.delete(id)
					timer.run()
				}
		},
	}
}

test('a success toast leaves after its time; an error stays longer', () => {
	const time = fakeClock()
	const toasts = createToasts(time.clock)
	toasts.success(m.toast.subscribed('Increment'))
	toasts.error('Couldn’t unsubscribe. Try again.')
	time.advance(TOAST_MS.success)
	assert.deepEqual(
		get(toasts).map((toast) => toast.tone),
		['error'],
	)
	time.advance(TOAST_MS.error - TOAST_MS.success)
	assert.deepEqual(get(toasts), [])
})

test('the same message restarts its toast instead of stacking', () => {
	const time = fakeClock()
	const toasts = createToasts(time.clock)
	toasts.error('You’re offline.')
	time.advance(TOAST_MS.error - 10)
	toasts.error('You’re offline.')
	time.advance(20)
	assert.equal(get(toasts).length, 1)
})

test('hover keeps a toast; letting go gives it its full time again', () => {
	const time = fakeClock()
	const toasts = createToasts(time.clock)
	const id = toasts.success('Saved')
	toasts.hold(id, true)
	time.advance(TOAST_MS.success * 3)
	assert.equal(get(toasts).length, 1)
	toasts.hold(id, false)
	time.advance(TOAST_MS.success)
	assert.equal(get(toasts).length, 0)
})

test('only the newest few show; an empty message shows nothing', () => {
	const toasts = createToasts(fakeClock().clock)
	toasts.success('')
	for (let index = 0; index < MAX_TOASTS + 2; index++)
		toasts.success(`Saved ${index}`)
	assert.deepEqual(
		get(toasts).map((toast) => toast.message),
		Array.from({ length: MAX_TOASTS }, (_, index) => `Saved ${index + 2}`),
	)
})

test('a toast with Undo stays longer, and Undo runs once and closes it', () => {
	const time = fakeClock()
	const toasts = createToasts(time.clock)
	let undone = 0
	const id = toasts.success(m.toast.postUnmuted, { undo: () => undone++ })
	time.advance(TOAST_MS.success)
	assert.equal(get(toasts).length, 1)
	toasts.undo(id)
	toasts.undo(id)
	assert.equal(undone, 1)
	assert.deepEqual(get(toasts), [])
	toasts.success(m.toast.postUnmuted, { undo: () => undone++ })
	time.advance(UNDO_TOAST_MS)
	assert.deepEqual(get(toasts), [])
})

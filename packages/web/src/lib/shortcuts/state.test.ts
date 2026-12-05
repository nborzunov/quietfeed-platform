import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import { ApiError, type ShortcutSettings } from '../api.ts'
import { messages as m } from '../i18n/en.ts'
import { createShortcutState } from './state.ts'

function setup(
	initial: Record<string, string> = {},
	fail: { update?: ApiError; resetAll?: boolean; load?: boolean } = {},
) {
	let stored: ShortcutSettings = { custom: { ...initial } }
	const calls: string[] = []
	let timer: (() => void) | null = null
	const state = createShortcutState({
		getShortcuts: async () => {
			calls.push('get')
			if (fail.load) throw new ApiError(503, 'unavailable')
			return stored
		},
		updateShortcut: async (action, binding) => {
			calls.push(`put:${action}:${binding}`)
			if (fail.update) throw fail.update
			stored = { custom: { ...stored.custom, [action]: binding } }
			return stored
		},
		resetShortcut: async (action) => {
			calls.push(`reset:${action}`)
			const custom = { ...stored.custom }
			delete custom[action]
			stored = { custom }
			return stored
		},
		resetAllShortcuts: async () => {
			calls.push('reset-all')
			if (fail.resetAll) throw new ApiError(503, 'unavailable')
			stored = { custom: {} }
			return stored
		},
		setTimer: (run) => {
			timer = run
			return 1
		},
		clearTimer: () => {
			timer = null
		},
	})
	const key = (value: string, shiftKey = false) => {
		let prevented = false
		state.recordKey({
			key: value,
			code: '',
			ctrlKey: false,
			altKey: false,
			shiftKey,
			metaKey: false,
			isComposing: false,
			preventDefault: () => {
				prevented = true
			},
		})
		return prevented
	}
	return {
		state,
		calls,
		key,
		elapse: () => {
			const run = timer
			timer = null
			run?.()
		},
		stored: () => stored,
	}
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

test('defaults show before the account keys load, then the account keys', async () => {
	const { state } = setup({ 'subscription.refresh': 'shift+r' })
	assert.equal(get(state).bindings['subscription.refresh'], 'r')
	await state.load()
	assert.equal(get(state).bindings['subscription.refresh'], 'shift+r')
	state.clear()
	assert.equal(get(state).bindings['subscription.refresh'], 'r')
})

test('a modifier chord records at once and saves', async () => {
	const { state, calls, key } = setup()
	await state.load()
	state.startRecording('subscription.refresh')
	assert.equal(get(state).recording?.action, 'subscription.refresh')
	assert.equal(key('R', true), true)
	await settle()
	assert.deepEqual(calls.slice(1), ['put:subscription.refresh:shift+r'])
	assert.equal(get(state).recording, null)
	assert.equal(get(state).bindings['subscription.refresh'], 'shift+r')
})

test('a plain key waits a second for a second key: one key alone, or a sequence', async () => {
	const { state, calls, key, elapse } = setup()
	await state.load()
	state.startRecording('subscription.refresh')
	key('q')
	assert.equal(get(state).recording?.first, 'q')
	elapse()
	await settle()
	state.startRecording('post.openOriginal')
	key('g')
	key('o')
	await settle()
	assert.deepEqual(calls.slice(1), [
		'put:subscription.refresh:q',
		'put:post.openOriginal:g o',
	])
})

test('Escape cancels recording without saving', async () => {
	const { state, calls, key } = setup()
	await state.load()
	state.startRecording('post.next')
	key('Escape')
	assert.equal(get(state).recording, null)
	assert.deepEqual(calls, ['get'])
})

test('a key another action uses is refused and names that action', async () => {
	const { state, calls, key, elapse } = setup()
	await state.load()
	state.startRecording('subscription.refresh')
	key('s')
	elapse()
	assert.deepEqual(get(state).refusal, {
		action: 'subscription.refresh',
		message: m.shortcuts.conflict('s', m.shortcuts.actions['post.later']),
	})
	assert.deepEqual(calls, ['get'])
	assert.equal(get(state).bindings['subscription.refresh'], 'r')
	state.startRecording('subscription.refresh')
	assert.equal(get(state).refusal, null)
})

test('reserved keys are refused', async () => {
	const { state, key } = setup()
	await state.load()
	state.startRecording('post.next')
	key(' ')
	assert.equal(
		get(state).refusal?.message,
		m.shortcuts.reserved(m.shortcuts.keys.space),
	)
})

test('a failed save goes back to the saved key and says why', async () => {
	const { state, key } = setup({}, { update: new ApiError(503, 'unavailable') })
	await state.load()
	state.startRecording('subscription.refresh')
	key('R', true)
	await settle()
	assert.equal(get(state).bindings['subscription.refresh'], 'r')
	assert.ok(get(state).message.length > 0)
})

test('a conflict the server found (another device) reloads the keys', async () => {
	const { state, calls, key } = setup(
		{},
		{ update: new ApiError(409, 'shortcut-conflict') },
	)
	await state.load()
	state.startRecording('subscription.refresh')
	key('R', true)
	await settle()
	assert.deepEqual(calls, ['get', 'put:subscription.refresh:shift+r', 'get'])
	assert.equal(get(state).message, m.errors.shortcutConflict)
	// The tab works again: nothing stays saving.
	assert.equal(get(state).saving, null)
})

test('reset applies at once, without confirmation', async () => {
	const { state, calls } = setup({ 'subscription.refresh': 'shift+r' })
	await state.load()
	await state.reset('subscription.refresh')
	assert.deepEqual(calls, ['get', 'reset:subscription.refresh'])
	assert.equal(get(state).bindings['subscription.refresh'], 'r')
})

test('reset removes the key of an action that has none by default', async () => {
	const { state, calls } = setup({ 'topics.organize': 'e' })
	await state.load()
	assert.equal(get(state).bindings['topics.organize'], 'e')
	await state.reset('topics.organize')
	assert.deepEqual(calls, ['get', 'reset:topics.organize'])
	assert.equal(get(state).bindings['topics.organize'], null)
})

test('reset all asks first, then gives every action its default', async () => {
	const { state, calls } = setup({
		'subscription.refresh': 'shift+r',
		'post.later': 'shift+l',
	})
	await state.load()
	assert.equal(get(state).changedCount, 2)
	state.setResetAllOpen(true)
	assert.equal(get(state).resetAllOpen, true)
	assert.deepEqual(calls, ['get'])
	await state.confirmResetAll()
	assert.deepEqual(calls, ['get', 'reset-all'])
	assert.equal(get(state).resetAllOpen, false)
	assert.equal(get(state).changedCount, 0)
})

test('a failed reset all keeps the dialog open with the reason', async () => {
	const { state } = setup({ 'post.later': 'shift+l' }, { resetAll: true })
	await state.load()
	state.setResetAllOpen(true)
	await state.confirmResetAll()
	assert.equal(get(state).resetAllOpen, true)
	assert.equal(get(state).bindings['post.later'], 'shift+l')
	assert.ok(get(state).message.length > 0)
})

test('the shortcut list opens and closes', () => {
	const { state } = setup()
	state.setListOpen(true)
	assert.equal(get(state).listOpen, true)
	state.setListOpen(false)
	assert.equal(get(state).listOpen, false)
})

test('recording and reset cannot overlap a Shortcut save', async () => {
	const calls: string[] = []
	const { promise, resolve } = Promise.withResolvers<ShortcutSettings>()
	const state = createShortcutState({
		updateShortcut: async (_action, binding) => {
			calls.push(binding)
			return promise
		},
		resetShortcut: async () => {
			calls.push('reset')
			return { custom: {} }
		},
	})
	const action = 'subscription.refresh'
	const press = (key: string) =>
		state.recordKey({
			key,
			code: '',
			ctrlKey: false,
			altKey: false,
			shiftKey: true,
			metaKey: false,
			isComposing: false,
			preventDefault() {},
		})

	state.startRecording(action)
	press('R')
	state.startRecording(action)
	press('T')
	await state.reset(action)
	assert.deepEqual(calls, ['shift+r'])
	assert.equal(get(state).saving, action)
	assert.equal(get(state).recording, null)

	resolve({ custom: { [action]: 'shift+r' } })
	await settle()
	assert.equal(get(state).bindings[action], 'shift+r')
	assert.equal(get(state).saving, null)
})

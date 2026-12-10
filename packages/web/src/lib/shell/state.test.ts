import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import { ApiError } from '../api.ts'
import { toasts } from '../toasts/toasts.ts'
import { createShellState } from './state.ts'

function setup(signOut: () => Promise<unknown> = async () => ({ ok: true })) {
	const visited: { href: string; invalidateAll?: boolean }[] = []
	const shell = createShellState({
		navigate: async (href, options) => {
			visited.push({ href, ...options })
		},
		signOut,
	})
	return { shell, visited }
}

test('Add and the shortcut list open where the reader and Settings own them', async () => {
	const { shell, visited } = setup()
	await shell.add()
	await shell.shortcuts()
	assert.deepEqual(
		visited.map((v) => v.href),
		['/?add=1', '/settings?tab=shortcuts'],
	)
})

test('signing out reloads the app at the start page, once at a time', async () => {
	let calls = 0
	let release!: () => void
	const { shell, visited } = setup(async () => {
		calls++
		await new Promise<void>((resolve) => (release = resolve))
	})
	const first = shell.signOut()
	void shell.signOut()
	assert.equal(get(shell.signingOut), true)
	release()
	await first
	assert.equal(calls, 1)
	assert.equal(get(shell.signingOut), false)
	assert.deepEqual(visited, [{ href: '/', invalidateAll: true }])
})

test('a failed sign-out stays put and says why', async () => {
	const shown: string[] = []
	const stop = toasts.subscribe((list) => {
		for (const toast of list) shown.push(toast.message)
	})
	const { shell, visited } = setup(async () => {
		throw new ApiError(503, 'unavailable')
	})
	await shell.signOut()
	stop()
	assert.equal(visited.length, 0)
	assert.equal(get(shell.signingOut), false)
	assert.ok(shown.length > 0)
})

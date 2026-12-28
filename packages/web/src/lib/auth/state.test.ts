import assert from 'node:assert/strict'
import { test } from 'node:test'
import { messages as m } from '../i18n/en.ts'
import { get } from 'svelte/store'
import { ApiError } from '../api.ts'
import { createSignInState } from './state.ts'

test('sign-in preserves the phase on failure and supports verification retry', async () => {
	let fail = true
	let signedIn = 0
	const signIn = createSignInState({
		request: async () => ({ ok: true }),
		verify: async () => {
			if (fail) {
				fail = false
				throw new ApiError(401, 'invalid-code')
			}
			return {
				id: 'user',
				email: 'reader@example.com',
				searchEnabled: false,
				searchText: true,
			}
		},
		onSignedIn: async () => {
			signedIn += 1
		},
	})
	signIn.setEmail('reader@example.com')
	await signIn.sendCode()
	assert.equal(get(signIn).phase, 'code')
	signIn.setCode('123456')
	await signIn.verifyCode()
	assert.equal(get(signIn).message, m.errors.invalidCode)
	assert.equal(get(signIn).error, true)
	assert.equal(get(signIn).busy, false)
	await signIn.verifyCode()
	assert.equal(get(signIn).error, false)
	assert.equal(signedIn, 1)
	assert.equal(get(signIn).code, '')
})

test('disposing sign-in ignores a pending response', async () => {
	let resolve!: (value: { ok: true }) => void
	const signIn = createSignInState({
		request: () =>
			new Promise((done) => {
				resolve = done
			}),
		onSignedIn: async () => {
			assert.fail('disposed sign-in must not navigate')
		},
	})
	signIn.setEmail('reader@example.com')
	const pending = signIn.sendCode()
	signIn.dispose()
	resolve({ ok: true })
	await pending
	assert.equal(get(signIn).phase, 'email')
})

test('changing email clears the old challenge and sends the next code to the corrected address', async () => {
	const requested: string[] = []
	const signIn = createSignInState({
		request: async (email) => {
			requested.push(email)
			return { ok: true }
		},
		onSignedIn: async () => {},
	})
	signIn.setEmail('typo@example.com')
	await signIn.sendCode()
	signIn.setCode('123456')
	signIn.changeEmail()
	assert.equal(get(signIn).phase, 'email')
	assert.equal(get(signIn).code, '')
	assert.equal(get(signIn).message, '')
	assert.equal(get(signIn).email, 'typo@example.com')
	signIn.setEmail('correct@example.com')
	await signIn.sendCode()
	assert.deepEqual(requested, ['typo@example.com', 'correct@example.com'])
	signIn.dispose()
})

test('a pasted code keeps only its six digits, as if typed', () => {
	const signIn = createSignInState({ onSignedIn: async () => {} })
	for (const pasted of [
		'482913',
		' 482 913 ',
		'482-913',
		'Code: 482913',
		'4829135',
	])
		signIn.setCode(pasted)
	assert.equal(get(signIn).code, '482913')
	signIn.setCode('Your code is 123 456.')
	assert.equal(get(signIn).code, '123456')
	signIn.setCode('12a')
	assert.equal(get(signIn).code, '12')
})

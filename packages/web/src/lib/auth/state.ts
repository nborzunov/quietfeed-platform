import { messages as m } from '#lib/i18n/en.ts'
import { writable } from 'svelte/store'
import { errorMessage, requestSignInCode, verifySignInCode } from '../api.ts'

/** Sign-in state and effects are independent of form rendering. */
export function createSignInState(effects: {
	onSignedIn: () => Promise<void>
	request?: typeof requestSignInCode
	verify?: typeof verifySignInCode
}) {
	const request = effects.request ?? requestSignInCode
	const verify = effects.verify ?? verifySignInCode
	const state = writable({
		email: '',
		code: '',
		phase: 'email' as 'email' | 'code',
		message: '',
		/** Whether `message` reports a failure (shown under the field) or news ("A new code is on its way"). */
		error: false,
		busy: false,
	})
	let current: Parameters<typeof state.set>[0]
	state.subscribe((value) => {
		current = value
	})
	let disposed = false
	return {
		subscribe: state.subscribe,
		setEmail(email: string) {
			if (!disposed && !current.busy) state.update((s) => ({ ...s, email }))
		},
		/**
		 * Keeps the digits of what was typed or pasted, at most six, so a pasted
		 * "482 913" or "Code: 482913" works like typing it (DESIGN.md → Forms).
		 */
		setCode(input: string) {
			const code = input.replace(/\D/g, '').slice(0, 6)
			if (!disposed && !current.busy) state.update((s) => ({ ...s, code }))
		},
		changeEmail() {
			if (disposed || current.busy) return
			state.update((s) => ({
				...s,
				phase: 'email',
				code: '',
				message: '',
				error: false,
			}))
		},
		async sendCode() {
			if (disposed || current.busy) return
			const email = current.email
			const resending = current.phase === 'code'
			state.update((s) => ({ ...s, busy: true, message: '', error: false }))
			try {
				await request(email)
				if (!disposed)
					state.update((s) => ({
						...s,
						phase: 'code',
						message: resending ? m.aNewCodeIsOnItsWay : '',
					}))
			} catch (error) {
				if (!disposed)
					state.update((s) => ({
						...s,
						message: errorMessage(error),
						error: true,
					}))
			} finally {
				if (!disposed) state.update((s) => ({ ...s, busy: false }))
			}
		},
		async verifyCode() {
			if (disposed || current.busy || current.phase !== 'code') return
			const { email, code } = current
			state.update((s) => ({ ...s, busy: true, message: '', error: false }))
			try {
				await verify(email, code.trim())
				if (disposed) return
				state.update((s) => ({ ...s, code: '' }))
				await effects.onSignedIn()
			} catch (error) {
				if (!disposed)
					state.update((s) => ({
						...s,
						message: errorMessage(error),
						error: true,
					}))
			} finally {
				if (!disposed) state.update((s) => ({ ...s, busy: false }))
			}
		},
		dispose() {
			disposed = true
		},
	}
}

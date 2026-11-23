import { writable } from 'svelte/store'
import {
	ApiError,
	applyUnsubscribe,
	errorMessage,
	previewUnsubscribe,
	type UnsubscribeResult,
} from '../api.ts'

/** Where emails link to change notification settings. */
export const manageNotificationsHref = '/settings?tab=notifications'

export type UnsubscribePhase =
	/** Checking the link. */
	| 'loading'
	/** The link is valid; waiting for the reader to confirm. */
	| 'confirm'
	| 'done'
	/** Missing, tampered or expired link (the API answers 400). */
	| 'invalid'
	/** The API could not be reached or failed; Retry repeats the failed step. */
	| 'error'

export type UnsubscribeView = {
	phase: UnsubscribePhase
	result?: UnsubscribeResult
	busy: boolean
	message: string
}

/**
 * The email unsubscribe flow: check the signed link, confirm, apply. Nothing
 * changes until the reader confirms, so mail scanners that open links do not
 * unsubscribe anyone (the API's one-click endpoint covers RFC 8058 clients).
 */
export function createUnsubscribeState(options: {
	token: string | null
	preview?: typeof previewUnsubscribe
	apply?: typeof applyUnsubscribe
}) {
	const preview = options.preview ?? previewUnsubscribe
	const apply = options.apply ?? applyUnsubscribe
	const token = options.token?.trim() ?? ''
	const state = writable<UnsubscribeView>({
		phase: token ? 'loading' : 'invalid',
		busy: false,
		message: '',
	})
	let current!: UnsubscribeView
	state.subscribe((value) => {
		current = value
	})
	let disposed = false
	let failedStep: 'preview' | 'apply' = 'preview'

	async function run(
		step: 'preview' | 'apply',
		work: () => Promise<UnsubscribeResult>,
	) {
		state.update((s) => ({ ...s, busy: true, message: '' }))
		try {
			const result = await work()
			if (!disposed)
				state.set({
					phase: step === 'preview' ? 'confirm' : 'done',
					result,
					busy: false,
					message: '',
				})
		} catch (error) {
			if (disposed) return
			failedStep = step
			const invalid = error instanceof ApiError && error.status === 400
			state.update((s) => ({
				...s,
				phase: invalid ? 'invalid' : 'error',
				busy: false,
				message: invalid ? '' : errorMessage(error),
			}))
		}
	}

	return {
		subscribe: state.subscribe,
		async load() {
			if (disposed || !token || current.busy) return
			await run('preview', () => preview(token))
		},
		async confirm() {
			if (disposed || current.busy || current.phase !== 'confirm') return
			await run('apply', () => apply(token))
		},
		async retry() {
			if (disposed || current.busy || current.phase !== 'error') return
			await run(failedStep, () =>
				failedStep === 'preview' ? preview(token) : apply(token),
			)
		},
		dispose() {
			disposed = true
		},
	}
}

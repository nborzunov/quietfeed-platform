import { writable } from 'svelte/store'
import * as api from '../api.ts'
import { signOutHere } from '../push/account.ts'
import { ADD_SOURCE_HREF } from '../reader/href.ts'
import { toasts } from '../toasts/toasts.ts'

/**
 * The rail's actions on pages outside the reader (Notifications, Digests).
 * The reader owns Add and the shortcut list, so here they navigate to them.
 */
export function createShellState(deps: {
	navigate: (
		href: string,
		options?: { invalidateAll?: boolean },
	) => Promise<void>
	signOut?: () => Promise<unknown>
}) {
	const signOut = deps.signOut ?? (() => signOutHere())
	const signingOut = writable(false)
	let busy = false
	return {
		signingOut: { subscribe: signingOut.subscribe },
		add: () => deps.navigate(ADD_SOURCE_HREF),
		shortcuts: () => deps.navigate('/settings?tab=shortcuts'),
		async signOut() {
			if (busy) return
			busy = true
			signingOut.set(true)
			try {
				await signOut()
				await deps.navigate('/', { invalidateAll: true })
			} catch (error) {
				toasts.error(api.errorMessage(error))
			} finally {
				busy = false
				signingOut.set(false)
			}
		},
	}
}

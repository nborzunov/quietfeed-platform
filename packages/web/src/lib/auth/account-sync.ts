const NAME = 'media-crawler-account'

type Listener = () => void

/**
 * Tabs of this app tell each other when the account changes (sign-in,
 * sign-out, deletion). A BroadcastChannel carries it; where there is none, a
 * localStorage write does, since `storage` events reach only the other tabs.
 * Neither delivers to the tab that announced.
 */
export function createAccountSync(env: {
	BroadcastChannel?: typeof BroadcastChannel
	window?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>
	storage?: Pick<Storage, 'setItem'>
}) {
	const listeners = new Set<Listener>()
	const hear = () => {
		for (const listener of [...listeners]) listener()
	}
	const channel = env.BroadcastChannel ? new env.BroadcastChannel(NAME) : null
	channel?.addEventListener('message', hear)
	// Never keeps a Node process (tests) alive.
	;(channel as { unref?: () => void } | null)?.unref?.()

	const onStorage = (event: Event) => {
		if ((event as StorageEvent).key === NAME) hear()
	}
	if (!channel) env.window?.addEventListener('storage', onStorage)

	return {
		/** This tab changed the account. */
		announce() {
			if (channel) {
				channel.postMessage('changed')
				return
			}
			try {
				// A new value each time, so every announcement fires an event.
				env.storage?.setItem(NAME, `${Date.now()}:${Math.random()}`)
			} catch {
				/* Storage is optional; other tabs find out at their next 401. */
			}
		},
		/** Another tab changed the account. */
		listen(listener: Listener): () => void {
			listeners.add(listener)
			return () => listeners.delete(listener)
		},
		close() {
			channel?.close()
			env.window?.removeEventListener('storage', onStorage)
		},
	}
}

/** The account sync for this browser tab. */
export function browserAccountSync() {
	const hasWindow = typeof window !== 'undefined'
	let storage: Storage | undefined
	try {
		storage = hasWindow ? window.localStorage : undefined
	} catch {
		storage = undefined
	}
	return createAccountSync({
		BroadcastChannel:
			typeof BroadcastChannel === 'undefined' ? undefined : BroadcastChannel,
		window: hasWindow ? window : undefined,
		storage,
	})
}

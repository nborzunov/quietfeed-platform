import { writable } from 'svelte/store'

/**
 * First-run onboarding: from an empty library to the first opened Post.
 * - `subscribe`: nothing added yet; an empty library shows how to start.
 * - `open-post`: the first Subscriptions are in; their Post lists say to choose a Post.
 * - `done`: a Post was opened; the guide never comes back.
 */
export type OnboardingStep = 'subscribe' | 'open-post' | 'done'

export type Onboarding = {
	step: OnboardingStep
	/**
	 * Source links subscribed to during `open-post`, oldest first. More than one
	 * when the reader adds another Source before opening a Post.
	 */
	sources: string[]
}

const start = (): Onboarding => ({ step: 'subscribe', sources: [] })

function parse(record: string | null): Onboarding | null {
	const saved: unknown = JSON.parse(record ?? 'null')
	if (typeof saved !== 'object' || saved === null || !('step' in saved))
		return null
	if (saved.step === 'done') return { step: 'done', sources: [] }
	if (saved.step === 'subscribe') return start()
	if (saved.step !== 'open-post' || !('sources' in saved)) return null
	if (!Array.isArray(saved.sources)) return null
	const sources = saved.sources.filter((link) => typeof link === 'string')
	return sources.length > 0 ? { step: 'open-post', sources } : null
}

/** Progress is kept per account in this browser, like the reader's filters. */
export function createOnboarding(
	storage?: Pick<Storage, 'getItem' | 'setItem'>,
) {
	const store = writable(start())
	let current = start()
	let user: string | null = null
	store.subscribe((value) => {
		current = value
	})
	const key = () => `onboarding:${user}`

	function save(next: Onboarding) {
		store.set(next)
		try {
			;(storage ?? localStorage).setItem(key(), JSON.stringify(next))
		} catch {
			/* Storage is optional. */
		}
	}

	/** Takes over what this account's other tabs saved; false when nothing is saved. */
	function sync(): boolean {
		let saved: Onboarding | null = null
		try {
			saved = parse((storage ?? localStorage).getItem(key()))
		} catch {
			/* Storage is optional. */
		}
		if (saved) store.set(saved)
		return saved !== null
	}

	return {
		subscribe: store.subscribe,
		/** Loads the account's progress; opening again picks up other tabs' progress. */
		open(userId: string) {
			const changed = userId !== user
			user = userId
			if (!sync() && changed) store.set(start())
		},
		/**
		 * The account's Subscriptions as just loaded. The guide lets go of the ones
		 * that are gone (unsubscribed here or on another device) and starts over
		 * when none is left.
		 */
		library(rssLinks: readonly string[]) {
			if (current.step !== 'open-post') return
			const sources = current.sources.filter((link) => rssLinks.includes(link))
			if (sources.length === current.sources.length) return
			save(sources.length > 0 ? { step: 'open-post', sources } : start())
		},
		/** A Subscription was saved. Only an empty library starts the guide. */
		subscribed(
			rssLink: string,
			{ libraryWasEmpty }: { libraryWasEmpty: boolean },
		) {
			sync()
			if (current.step === 'done') return
			if (current.step === 'subscribe' && !libraryWasEmpty) return
			if (current.sources.includes(rssLink)) return
			save({ step: 'open-post', sources: [...current.sources, rssLink] })
		},
		/** A Post opened: the guide ends, unless it is from a Source it doesn't cover. */
		openedPost(rssLink: string) {
			sync()
			if (current.step === 'done') return
			if (current.step === 'open-post' && !current.sources.includes(rssLink))
				return
			save({ step: 'done', sources: [] })
		},
	}
}

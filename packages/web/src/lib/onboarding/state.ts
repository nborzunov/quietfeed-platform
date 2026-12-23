import { writable } from 'svelte/store'
import type { TimelineFeed } from '../api.ts'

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

/** When the newest of `sources` was added; 0 when the record doesn't say. */
function parseAddedAt(record: string | null): number {
	const saved: unknown = JSON.parse(record ?? 'null')
	return typeof saved === 'object' &&
		saved !== null &&
		'addedAt' in saved &&
		typeof saved.addedAt === 'number'
		? saved.addedAt
		: 0
}

/**
 * Every Post of a Subscription is from before it, so all of them started read.
 * Marking a later Post read doesn't make it one of those.
 */
export function onlyEarlierPosts(
	feed: Pick<TimelineFeed, 'unreadCount' | 'latestPostAt' | 'subscribedAt'>,
): boolean {
	if (feed.unreadCount > 0) return false
	if (!feed.latestPostAt || !feed.subscribedAt) return true
	return Date.parse(feed.latestPostAt) <= Date.parse(feed.subscribedAt)
}

/** Progress is kept per account in this browser, like the reader's filters. */
export function createOnboarding(
	storage?: Pick<Storage, 'getItem' | 'setItem'>,
) {
	const store = writable(start())
	let current = start()
	let user: string | null = null
	let addedAt = 0
	store.subscribe((value) => {
		current = value
	})
	const key = () => `onboarding:${user}`

	function save(next: Onboarding) {
		store.set(next)
		try {
			;(storage ?? localStorage).setItem(
				key(),
				JSON.stringify({ ...next, addedAt }),
			)
		} catch {
			/* Storage is optional. */
		}
	}

	/** Takes over what this account's other tabs saved; false when nothing is saved. */
	function sync(): boolean {
		let saved: Onboarding | null = null
		try {
			const record = (storage ?? localStorage).getItem(key())
			saved = parse(record)
			if (saved) addedAt = parseAddedAt(record)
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
			if (sync() || !changed) return
			addedAt = 0
			store.set(start())
		},
		/**
		 * The account's Subscriptions, asked for at `askedAt`. The guide lets go of the ones
		 * that are gone (unsubscribed here or on another device) and starts over
		 * when none is left. A list asked for before the newest one was added (in
		 * another tab) can't tell.
		 */
		library(rssLinks: readonly string[], askedAt = Date.now()) {
			if (current.step !== 'open-post' || askedAt < addedAt) return
			const sources = current.sources.filter((link) => rssLinks.includes(link))
			if (sources.length === current.sources.length) return
			save(sources.length > 0 ? { step: 'open-post', sources } : start())
		},
		/** A Subscription was saved. Only an empty library starts the guide. */
		subscribed(
			rssLink: string,
			{ libraryWasEmpty }: { libraryWasEmpty: boolean },
		) {
			// Another tab's unsubscribe can restart the guide; this tab's library is
			// then out of date, but the reader still hasn't opened a Post.
			const guiding = current.step === 'open-post'
			sync()
			if (current.step === 'done') return
			if (current.step === 'subscribe' && !libraryWasEmpty && !guiding) return
			if (current.sources.includes(rssLink)) return
			addedAt = Date.now()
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

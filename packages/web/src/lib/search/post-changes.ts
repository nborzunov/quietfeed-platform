import { writable } from 'svelte/store'
import type { PostSummary } from '../api.ts'

/** A Post's state for this reader, as far as it changed; undefined means the mark was removed. */
export type PostChange = Partial<
	Pick<PostSummary, 'read' | 'favoriteAt' | 'laterAt' | 'playback'>
>

/** The Post with the change on it. */
export function withChange<P extends PostSummary>(
	post: P,
	change: PostChange,
): P {
	const next = { ...post, ...change }
	if (!next.favoriteAt) delete next.favoriteAt
	if (!next.laterAt) delete next.laterAt
	return next
}

export type PostChanges = ReturnType<typeof createPostChanges>

/**
 * What changed on Posts, here or elsewhere, in order. Loaded data shows the
 * changes made since it was asked for: take `now()` before asking, and lay
 * `since()` over the answer.
 */
export function createPostChanges() {
	const { subscribe, set } = writable(0)
	/** Counts changes; never goes back, so an old `now()` stays old. */
	let count = 0
	const byPost = new Map<string, Map<string, { value: unknown; at: number }>>()
	return {
		/** Tells when anything changed. */
		subscribe,
		now: () => count,
		record(postId: string, change: PostChange) {
			count += 1
			const fields = byPost.get(postId) ?? new Map()
			for (const [field, value] of Object.entries(change))
				fields.set(field, { value, at: count })
			byPost.set(postId, fields)
			set(count)
		},
		since(moment: number, postId: string): PostChange {
			const fields = [...(byPost.get(postId) ?? [])]
			return Object.fromEntries(
				fields
					.filter(([, { at }]) => at > moment)
					.map(([field, { value }]) => [field, value]),
			)
		},
		/** Another reader signed in: nothing recorded is theirs. */
		forget() {
			byPost.clear()
			set(++count)
		},
	}
}

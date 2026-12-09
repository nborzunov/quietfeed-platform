import { writable } from 'svelte/store'
import * as api from '../api.ts'
import { toasts } from '../toasts/toasts.ts'
import { sharedRealtime, type Realtime } from '../realtime/state.ts'

export type DigestFilter = 'all' | 'unread'

/** The Digest's groups under a filter; Sources left without Posts are dropped. */
export function visibleGroups(
	detail: api.DigestDetail,
	filter: DigestFilter,
): api.DigestSourceGroup[] {
	if (filter === 'all') return detail.groups
	return detail.groups
		.map((group) => ({
			...group,
			posts: group.posts.filter((item) => !item.read),
		}))
		.filter((group) => group.posts.length > 0)
}

/** "N of M unread", from the Posts' current state. */
export function unreadSummary(detail: api.DigestDetail): {
	unread: number
	total: number
} {
	let unread = 0
	let total = 0
	for (const group of detail.groups) {
		for (const item of group.posts) {
			total++
			if (!item.read) unread++
		}
	}
	return { unread, total }
}

function patchPost(
	detail: api.DigestDetail,
	postId: string,
	change: (item: api.DigestPost) => api.DigestPost,
): api.DigestDetail {
	const groups = detail.groups.map((group) => ({
		...group,
		posts: group.posts.map((item) =>
			item.postId === postId ? change(item) : item,
		),
	}))
	const next = { ...detail, groups }
	return { ...next, unreadCount: unreadSummary(next).unread }
}

type DigestEffects = {
	getDigest: typeof api.getDigest
	toggleRead: typeof api.toggleRead
	toggleCollection: typeof api.toggleCollection
	realtime: Pick<Realtime, 'on' | 'onRefetch'>
}

export type DigestViewState = {
	status: 'loading' | 'ready' | 'missing' | 'error'
	detail: api.DigestDetail | null
	filter: DigestFilter
	busy: boolean
	/** Load failure, or the last failed action. */
	message: string
}

/**
 * One Digest page: loads it, filters All/Unread and runs the Post actions
 * (read, Favorite, Later), applying each result to the shown Digest.
 */
export function createDigestState(
	input: { digestId: string; userId: string } & Partial<DigestEffects>,
) {
	const deps: DigestEffects = {
		getDigest: api.getDigest,
		toggleRead: api.toggleRead,
		toggleCollection: api.toggleCollection,
		realtime: input.realtime ?? sharedRealtime(),
		...input,
	}
	const state = writable<DigestViewState>({
		status: 'loading',
		detail: null,
		filter: 'all',
		busy: false,
		message: '',
	})
	let current!: DigestViewState
	state.subscribe((value) => {
		current = value
	})
	let disposed = false
	/**
	 * Bumped by every load, action and live change, so a background reload that
	 * started before one of them never overwrites the newer state.
	 */
	let version = 0
	const patch = (change: Partial<DigestViewState>) => {
		if (!disposed) state.update((s) => ({ ...s, ...change }))
	}

	async function act(
		work: () => Promise<(detail: api.DigestDetail) => api.DigestDetail>,
	) {
		if (disposed || current.busy || !current.detail) return
		patch({ busy: true, message: '' })
		version += 1
		try {
			const apply = await work()
			version += 1
			if (current.detail) patch({ detail: apply(current.detail) })
		} catch (error) {
			if (disposed) return
			const message = api.errorMessage(error)
			patch({ message })
			toasts.error(message)
		} finally {
			patch({ busy: false })
		}
	}

	return {
		subscribe: state.subscribe,
		async load() {
			// A full load supersedes any background reload already running.
			version += 1
			patch({ status: 'loading', message: '' })
			try {
				const detail = await deps.getDigest(input.digestId)
				patch({ status: 'ready', detail })
			} catch (error) {
				if (error instanceof api.ApiError && error.status === 404) {
					patch({ status: 'missing', detail: null })
					return
				}
				patch({ status: 'error', message: api.errorMessage(error) })
			}
		},
		setFilter(filter: DigestFilter) {
			patch({ filter })
		},
		async toggleRead(postId: string) {
			await act(async () => {
				const result = await deps.toggleRead(input.userId, postId)
				return (detail) =>
					patchPost(detail, postId, (item) => ({
						...item,
						read: result.read,
					}))
			})
		},
		async toggleCollection(postId: string, collection: 'favorite' | 'later') {
			await act(async () => {
				// The server's answer, not a flip of what is shown: the live event for
				// this same change may already have been applied.
				const result = await deps.toggleCollection(
					input.userId,
					postId,
					collection,
				)
				return (detail) =>
					patchPost(detail, postId, (item) => ({
						...item,
						favoriteAt: result.favoriteAt,
						laterAt: result.laterAt,
					}))
			})
		},
		/**
		 * Keeps read, Favorite and Later in step with other tabs and devices; while
		 * the stream is down the polling fallback reloads the Digest. Returns stop.
		 */
		listen(): () => void {
			const offs = [
				deps.realtime.on('userPost.changed', (event) => {
					if (!current.detail) return
					version += 1
					patch({
						detail: patchPost(current.detail, event.postId, (item) =>
							item.rssLink !== event.rssLink
								? item
								: {
										...item,
										read: event.read,
										favoriteAt: event.favoriteAt ?? undefined,
										laterAt: event.laterAt ?? undefined,
									},
						),
					})
				}),
				deps.realtime.onRefetch(async () => {
					if (current.status !== 'ready') return
					const mine = version
					// A failed background reload keeps the Digest on screen; the next poll retries.
					const detail = await deps.getDigest(input.digestId).catch(() => null)
					if (detail && mine === version) patch({ detail })
				}),
			]
			return () => offs.forEach((off) => off())
		},
		dispose() {
			disposed = true
		},
	}
}

type HistoryEffects = { listDigests: typeof api.listDigests }

export type DigestHistoryViewState = {
	status: 'loading' | 'ready' | 'error'
	digests: api.DigestSummary[]
	nextCursor: string | null
	loadingMore: boolean
	message: string
}

/** Digest history: newest first, older pages appended on request. */
export function createDigestHistoryState(
	overrides: Partial<HistoryEffects> = {},
) {
	const deps: HistoryEffects = { listDigests: api.listDigests, ...overrides }
	const state = writable<DigestHistoryViewState>({
		status: 'loading',
		digests: [],
		nextCursor: null,
		loadingMore: false,
		message: '',
	})
	let current!: DigestHistoryViewState
	state.subscribe((value) => {
		current = value
	})
	let disposed = false
	const patch = (change: Partial<DigestHistoryViewState>) => {
		if (!disposed) state.update((s) => ({ ...s, ...change }))
	}

	return {
		subscribe: state.subscribe,
		async load() {
			patch({ status: 'loading', message: '' })
			try {
				const page = await deps.listDigests()
				patch({
					status: 'ready',
					digests: page.digests,
					nextCursor: page.nextCursor,
				})
			} catch (error) {
				patch({ status: 'error', message: api.errorMessage(error) })
			}
		},
		async loadMore() {
			const cursor = current.nextCursor
			if (disposed || current.loadingMore || !cursor) return
			patch({ loadingMore: true, message: '' })
			try {
				const page = await deps.listDigests({ cursor })
				patch({
					digests: [...current.digests, ...page.digests],
					nextCursor: page.nextCursor,
				})
			} catch (error) {
				patch({ message: api.errorMessage(error) })
			} finally {
				patch({ loadingMore: false })
			}
		},
		dispose() {
			disposed = true
		},
	}
}

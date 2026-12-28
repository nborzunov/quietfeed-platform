import { writable } from 'svelte/store'
import * as api from '../api.ts'
import type { OpenedPost } from '../api.ts'

/** The waits between asking whether the article is ready, in milliseconds. */
const WAITS = [1_000, 1_000, 2_000, 3_000, 5_000, 8_000, 13_000, 13_000]

type LoadedArticle = Pick<OpenedPost, 'postId' | 'content' | 'lengthSeconds'>

/** The open Post with its full article, once that is loaded. */
export function withFullArticle(
	post: OpenedPost | null,
	loaded: LoadedArticle | null,
): OpenedPost | null {
	if (!post || post.fullArticle || loaded?.postId !== post.postId) return post
	return { ...post, ...loaded, fullArticle: true }
}

/**
 * The full article of the open Post, when its feed sends only a summary: asks
 * the API to load it and holds it once it is there. Any trouble is quiet: the
 * summary stays on screen.
 */
export function createFullArticle(
	calls: Pick<typeof api, 'askForArticle' | 'getPost'> = api,
) {
	const loaded = writable<LoadedArticle | null>(null)
	let visit = 0
	let timer: ReturnType<typeof setTimeout> | undefined

	async function ask(userId: string, postId: string, asked: number) {
		const mine = visit
		const answer = await calls.askForArticle(userId, postId)
		if (mine !== visit) return
		if (answer === 'ready') {
			const { content, lengthSeconds } = await calls.getPost(userId, postId)
			if (mine === visit) loaded.set({ postId, content, lengthSeconds })
		} else if (answer === 'loading' && asked < WAITS.length)
			timer = setTimeout(
				() => void ask(userId, postId, asked + 1).catch(() => {}),
				WAITS[asked],
			)
	}

	function leave() {
		visit += 1
		clearTimeout(timer)
		loaded.set(null)
	}

	return {
		subscribe: loaded.subscribe,
		/** The reader opened the Post; pointing at its row, which loads it too, is no opening. */
		open(post: OpenedPost, userId: string) {
			leave()
			const isArticle = post.kind !== 'video' && post.kind !== 'podcast'
			if (isArticle && !post.short && !post.fullArticle)
				void ask(userId, post.postId, 0).catch(() => {})
		},
		leave,
	}
}

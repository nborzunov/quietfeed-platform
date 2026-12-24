import { ApiError, errorMessage, getPost, type OpenedPost } from '#lib/api.ts'
import type { PageLoad } from './$types'

/** The open Post. The words, filters and order stay out of this load, so typing never repeats it. */
export const load: PageLoad = async ({ parent, fetch, url }) => {
	const post = url.searchParams.get('post')
	const { account } = await parent()
	const none = {
		openedPost: null as OpenedPost | null,
		/** Why the open Post couldn't be loaded. */
		postError: null as string | null,
	}
	if (!post) return none
	try {
		return { ...none, openedPost: await getPost(account.id, post, fetch) }
	} catch (caught) {
		const missing = caught instanceof ApiError && caught.status === 404
		return { ...none, postError: missing ? null : errorMessage(caught) }
	}
}

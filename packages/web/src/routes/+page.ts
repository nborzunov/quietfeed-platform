import { errorMessage, getTimeline, type TimelineFeed } from '#lib/api.ts'
import type { PageLoad } from './$types'

export const load: PageLoad = async ({ parent, fetch }) => {
	const { account } = await parent()
	if (!account) return { feeds: [] as TimelineFeed[], error: null as string | null }

	try {
		const feeds = await getTimeline(account.id, fetch)
		return { feeds, error: null }
	} catch (error) {
		return { feeds: [] as TimelineFeed[], error: errorMessage(error) }
	}
}

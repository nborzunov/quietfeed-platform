import { errorMessage, getFeedItems, type FeedItem } from '#lib/api.ts'
import type { PageLoad } from './$types'

export const load: PageLoad = async ({ url, parent, fetch }) => {
	const { account } = await parent()
	const rss = url.searchParams.get('rss') ?? ''
	if (!account || rss.length === 0) {
		return { rss, items: [] as FeedItem[], error: null as string | null }
	}

	try {
		const items = await getFeedItems(account.id, rss, fetch)
		return { rss, items, error: null }
	} catch (error) {
		return { rss, items: [] as FeedItem[], error: errorMessage(error) }
	}
}

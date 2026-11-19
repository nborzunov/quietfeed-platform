import {
	getCollection,
	errorMessage,
	getFeedItems,
	getTimeline,
	type FeedItem,
	type TimelineFeed,
} from '#lib/api.ts'
import { kindFromParam } from '#lib/reader/href.ts'
import type { PageLoad } from './$types'

export const load: PageLoad = async ({ parent, fetch, url }) => {
	const { account } = await parent()
	const kind = kindFromParam(url.searchParams.get('kind'))
	const source = url.searchParams.get('source') ?? ''
	const post = url.searchParams.get('post') ?? ''
	const empty = {
		kind,
		source,
		post,
		feeds: [] as TimelineFeed[],
		items: [] as FeedItem[],
		error: null as string | null,
		itemsError: null as string | null,
	}
	if (!account) return empty

	let feeds: TimelineFeed[] = []
	let error: string | null = null
	try {
		feeds = await getTimeline(account.id, fetch)
	} catch (caught) {
		error = errorMessage(caught)
	}

	if (source.length === 0) return { ...empty, feeds, error }

	try {
		const items = await (source === 'favorite' || source === 'later'
			? getCollection(account.id, source, fetch)
			: getFeedItems(account.id, source, fetch))
		return { ...empty, feeds, error, items }
	} catch (caught) {
		return { ...empty, feeds, error, itemsError: errorMessage(caught) }
	}
}

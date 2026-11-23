import { messages as m } from '#lib/i18n/en.ts'
import {
	getCollection,
	getNotificationSettings,
	errorMessage,
	getFeedItems,
	getTimeline,
	type FeedItem,
	type TimelineFeed,
} from '#lib/api.ts'
import { kindFromParam, resolveRouteKey } from '#lib/reader/href.ts'
import type { PageLoad } from './$types'

export const load: PageLoad = async ({ parent, fetch, url }) => {
	const { account } = await parent()
	const kind = kindFromParam(url.searchParams.get('kind'))
	let source = url.searchParams.get('source') ?? ''
	const post = url.searchParams.get('post') ?? ''
	const empty = {
		kind,
		source,
		post,
		feeds: [] as TimelineFeed[],
		items: [] as FeedItem[],
		error: null as string | null,
		itemsError: null as string | null,
		/** The global Email channel; it masks every per-Subscription Email choice. */
		emailEnabled: true,
	}
	if (!account) return empty
	const emailEnabled = await getNotificationSettings(fetch).then(
		(settings) => settings.channels.email,
		() => true,
	)

	let feeds: TimelineFeed[] = []
	let error: string | null = null
	try {
		feeds = await getTimeline(account.id, fetch)
	} catch (caught) {
		error = errorMessage(caught)
	}

	const resolved = resolveRouteKey(
		source,
		feeds.map((feed) => feed.rssLink),
	)
	if (resolved === null)
		return {
			...empty,
			emailEnabled,
			feeds,
			error,
			itemsError: m.thisSourceIsNoLongerInYourSubscriptions,
		}
	source = resolved
	if (source.length === 0) return { ...empty, emailEnabled, feeds, error }

	try {
		const items = await (source === 'favorite' || source === 'later'
			? getCollection(account.id, source, fetch)
			: getFeedItems(account.id, source, fetch))
		return {
			...empty,
			emailEnabled,
			source,
			post:
				resolveRouteKey(
					post,
					items.map((item) => item.postId),
				) ?? post,
			feeds,
			error,
			items,
		}
	} catch (caught) {
		return {
			...empty,
			emailEnabled,
			source,
			feeds,
			error,
			itemsError: errorMessage(caught),
		}
	}
}

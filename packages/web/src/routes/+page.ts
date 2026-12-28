import { messages as m } from '#lib/i18n/en.ts'
import {
	ApiError,
	errorMessage,
	getNotificationSettings,
	getPost,
	getTimeline,
	getTopics,
	listPosts,
	type OpenedPost,
	type PostListQuery,
	type TimelineFeed,
	type TopicTree,
} from '#lib/api.ts'
import { EMPTY_TREE } from '#lib/topics/tree.ts'
import {
	kindFromParam,
	knownPostId,
	rememberPostKeys,
	resolveRouteKey,
	routeKey,
	SUBSCRIPTIONS_VIEW,
	topicIdOf,
} from '#lib/reader/href.ts'
import { NEW_POSTS } from '#lib/reader/post-list.ts'
import type { Channels } from '#lib/notifications/rules.ts'
import type { PageLoad } from './$types'

/** How many pages a cold deep link to a compact Post key may walk to find it. */
const MAX_KEY_PAGES = 20

/** The list a compact Post key was opened from, without its filters. */
function baseQuery(source: string): PostListQuery {
	if (source === 'favorite' || source === 'later') return { list: source }
	if (source === NEW_POSTS || source === SUBSCRIPTIONS_VIEW)
		return { list: 'new' }
	const topicId = topicIdOf(source)
	if (topicId) return { list: 'topic', topicId }
	return { list: 'subscription', rssLink: source }
}

/** The Post id of a route key: known in this browser, or found in the view's pages. */
async function resolvePostKey(
	userId: string,
	key: string,
	source: string,
	fetchImpl: typeof fetch,
): Promise<string> {
	const known = knownPostId(key)
	if (known) return known
	let cursor: string | undefined
	for (let page = 0; page < MAX_KEY_PAGES; page++) {
		const found = await listPosts(
			userId,
			baseQuery(source),
			{ cursor },
			fetchImpl,
		)
		rememberPostKeys(found.posts.map((post) => post.postId))
		const match = found.posts.find((post) => routeKey(post.postId) === key)
		if (match) return match.postId
		if (!found.nextCursor) break
		cursor = found.nextCursor
	}
	return key
}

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
		/** When `feeds` was asked for, on this browser's clock. */
		feedsAskedAt: 0,
		/** The reader's Topics and where each Subscription sits. */
		topics: EMPTY_TREE as TopicTree,
		/** Why the Topics couldn't be loaded; the column then lists Subscriptions flat and can't organize. */
		topicsError: null as string | null,
		error: null as string | null,
		/** Why the open Source can't be listed (it is no longer followed). */
		itemsError: null as string | null,
		/** The open Post with its content, loaded when it opens. */
		openedPost: null as OpenedPost | null,
		/** When `openedPost` was asked for, on this browser's clock. */
		openedPostAskedAt: 0,
		/** Why the open Post couldn't be loaded. */
		postError: null as string | null,
		/** The global channels; one that is off masks its per-Subscription choices. */
		channels: { email: true, push: null } as Channels,
	}
	if (!account) return empty
	const channels = await getNotificationSettings(fetch).then(
		(settings) => settings.channels,
		() => empty.channels,
	)

	const feedsAskedAt = Date.now()
	let feeds: TimelineFeed[] = []
	let error: string | null = null
	// Without Topics the column still lists every Subscription; organizing waits.
	const topicsRequest = getTopics(fetch).then(
		(tree) => ({ tree, error: null }),
		(caught) => ({ tree: EMPTY_TREE, error: errorMessage(caught) }),
	)
	try {
		feeds = await getTimeline(account.id, fetch)
	} catch (caught) {
		error = errorMessage(caught)
	}
	const { tree: topics, error: topicsError } = await topicsRequest

	const resolved = resolveRouteKey(
		source,
		feeds.map((feed) => feed.rssLink),
	)
	if (resolved === null)
		return {
			...empty,
			channels,
			feeds,
			feedsAskedAt,
			topics,
			topicsError,
			error,
			itemsError: m.thisSourceIsNoLongerInYourSubscriptions,
		}
	source = resolved
	const base = {
		...empty,
		channels,
		source,
		feeds,
		feedsAskedAt,
		topics,
		topicsError,
		error,
	}
	if (!post) return base

	try {
		const postId = await resolvePostKey(account.id, post, source, fetch)
		const openedPostAskedAt = Date.now()
		const openedPost = await getPost(account.id, postId, fetch)
		return { ...base, post: postId, openedPost, openedPostAskedAt }
	} catch (caught) {
		const missing = caught instanceof ApiError && caught.status === 404
		return { ...base, postError: missing ? null : errorMessage(caught) }
	}
}

import type { SourceKind } from '../api.ts'
import { messages as m } from '../i18n/en.ts'

const names = m.onboarding.suggestedNames

/**
 * Sources an empty library offers to someone without a link at hand, one of
 * each Kind. Picking one opens Add a subscription on it; nothing is followed
 * until the reader subscribes.
 */
export const suggestedSources: readonly {
	name: string
	kind: SourceKind
	link: string
}[] = [
	{
		name: names.posts,
		kind: 'posts',
		link: 'https://www.quantamagazine.org/feed',
	},
	{
		name: names.video,
		kind: 'video',
		link: 'https://www.youtube.com/@veritasium',
	},
	{
		name: names.podcast,
		kind: 'podcast',
		link: 'https://open.spotify.com/show/2VRS1IJCTn2Nlkg33ZVfkM',
	},
]

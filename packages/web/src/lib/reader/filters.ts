import { messages as m } from '#lib/i18n/en.ts'
import { writable } from 'svelte/store'
import type { FeedItem, TimelineFeed } from '../api.ts'
export type Filters = {
	search: string
	unread: boolean
	favorites: boolean
	kind: string
	source: string
	sort: string
}
const defaults = (view: string): Filters => ({
	search: '',
	unread: false,
	favorites: false,
	kind: 'all',
	source: '',
	sort:
		view === 'later'
			? 'oldest'
			: view === 'favorite'
				? 'favorite'
				: 'publication',
})
export function createFilters(storage?: Pick<Storage, 'getItem' | 'setItem'>) {
	const store = writable(defaults('sources'))
	let key = ''
	let current = defaults('sources')
	store.subscribe((value) => {
		current = value
	})
	return {
		subscribe: store.subscribe,
		/** Loads the view's saved filters; `unread` (from a link) turns the Unread filter on. */
		open(userId: string, view: string, options: { unread?: boolean } = {}) {
			const next = `reader:${userId}:${view}`
			if (next === key) {
				if (options.unread && !current.unread) this.set({ unread: true })
				return
			}
			key = next
			let value = defaults(view)
			try {
				const saved = JSON.parse((storage ?? localStorage).getItem(key) ?? '{}')
				for (const field of ['unread', 'favorites'] as const)
					if (typeof saved[field] === 'boolean') value[field] = saved[field]
				for (const field of ['kind', 'source', 'sort'] as const)
					if (typeof saved[field] === 'string') value[field] = saved[field]
				value.sort =
					saved.reverse === true ? oppositeSort(value.sort) : value.sort
			} catch {
				/* Storage is optional. */
			}
			store.set(value)
			if (options.unread && !value.unread) this.set({ unread: true })
		},
		set(patch: Partial<Filters>) {
			store.set({ ...current, ...patch })
			try {
				const browserStorage = storage ?? localStorage
				const { search, ...saved } = current
				browserStorage.setItem(key, JSON.stringify(saved))
			} catch {
				/* Storage is optional. */
			}
		},
	}
}
const date = (value?: string) => {
	const result = Date.parse(value ?? '')
	return Number.isFinite(result) ? result : 0
}
export function filterPosts(items: FeedItem[], filter: Filters, view: string) {
	return items
		.filter(
			(item) =>
				(!filter.search ||
					item.title
						?.toLocaleLowerCase()
						.includes(filter.search.toLocaleLowerCase())) &&
				(view === 'favorite' || !filter.unread || !item.read) &&
				(!filter.favorites || !!item.favoriteAt) &&
				(filter.kind === 'all' || (item.kind ?? 'posts') === filter.kind) &&
				(!filter.source || item.rssLink === filter.source),
		)
		.sort(
			(a, b) =>
				sortDirection(filter.sort) *
				((filter.sort.split('-')[0] === 'favorite'
					? date(b.favoriteAt) - date(a.favoriteAt)
					: filter.sort === 'oldest'
						? date(a.laterAt) - date(b.laterAt)
						: filter.sort === 'newest'
							? date(b.laterAt) - date(a.laterAt)
							: date(b.pubDate) - date(a.pubDate)) ||
					a.postId.localeCompare(b.postId)),
		)
}
export function filterSources(feeds: TimelineFeed[], filter: Filters) {
	return feeds
		.filter(
			(feed) =>
				(!filter.unread || feed.unreadCount > 0) &&
				(!filter.search ||
					feed.feedTitle
						?.toLocaleLowerCase()
						.includes(filter.search.toLocaleLowerCase())),
		)
		.sort(
			(a, b) =>
				sortDirection(filter.sort) *
				((filter.sort.split('-')[0] === 'alphabetical'
					? (a.feedTitle ?? a.rssLink).localeCompare(b.feedTitle ?? b.rssLink)
					: filter.sort.split('-')[0] === 'unread'
						? b.unreadCount - a.unreadCount
						: filter.sort.split('-')[0] === 'subscribed'
							? date(b.subscribedAt) - date(a.subscribedAt)
							: date(b.latestPostAt) - date(a.latestPostAt)) ||
					a.rssLink.localeCompare(b.rssLink)),
		)
}

const opposite: Record<string, string> = {
	publication: 'publication-asc',
	'publication-asc': 'publication',
	alphabetical: 'alphabetical-desc',
	'alphabetical-desc': 'alphabetical',
	unread: 'unread-asc',
	'unread-asc': 'unread',
	subscribed: 'subscribed-asc',
	'subscribed-asc': 'subscribed',
	favorite: 'favorite-asc',
	'favorite-asc': 'favorite',
	oldest: 'newest',
	newest: 'oldest',
}
function oppositeSort(sort: string) {
	return opposite[sort] ?? sort
}
function sortDirection(sort: string) {
	return sort.endsWith('-asc') || sort === 'alphabetical-desc' ? -1 : 1
}

/** Each choice includes its direction; legacy reverse preferences migrate on open. */
export function sortOptions(scope: 'sources' | 'posts', view = '') {
	return scope === 'sources'
		? [
				{ value: 'publication', label: m.newestPosts },
				{ value: 'publication-asc', label: m.oldestPosts },
				{ value: 'alphabetical', label: m.titleAZ },
				{ value: 'alphabetical-desc', label: m.titleZA },
				{ value: 'unread', label: m.mostUnread },
				{ value: 'unread-asc', label: m.fewestUnread },
				{ value: 'subscribed', label: m.newestSubscriptions },
				{ value: 'subscribed-asc', label: m.oldestSubscriptions },
			]
		: [
				{ value: 'publication', label: m.newestPosts },
				{ value: 'publication-asc', label: m.oldestPosts },
				...(view === 'favorite'
					? [
							{ value: 'favorite', label: m.recentlyFavorited },
							{ value: 'favorite-asc', label: m.firstFavorited },
						]
					: []),
				...(view === 'later'
					? [
							{ value: 'newest', label: m.newestAdded },
							{ value: 'oldest', label: m.oldestAdded },
						]
					: []),
			]
}

import { messages as m } from '#lib/i18n/en.ts'
import { writable } from 'svelte/store'
import type { LengthFilter, ProgressFilter, TimelineFeed } from '../api.ts'
export type Filters = {
	search: string
	unread: boolean
	favorites: boolean
	/** Subscription and Topic lists: muted Posts show too. */
	showMuted?: boolean
	kind: string
	source: string
	/** Later only; none is any length. */
	length?: LengthFilter
	/** Later only; none is any progress. */
	progress?: ProgressFilter
	sort: string
	/** Subscriptions only: the Topic tree (on) or a flat list with Topic paths (off). */
	showTopics: boolean
}
/** The Subscriptions sort that keeps the order from the structure dialog. */
export const ORGANIZED_SORT = 'organized'
const LENGTHS = ['short', 'medium', 'long'] as const
const PROGRESSES = ['not-started', 'in-progress'] as const
const defaults = (view: string): Filters => ({
	search: '',
	unread: false,
	favorites: false,
	kind: 'all',
	source: '',
	// Every list pages by publication time unless the reader picks another order.
	sort: 'publication',
	showTopics: true,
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
				for (const field of [
					'unread',
					'favorites',
					'showMuted',
					'showTopics',
				] as const)
					if (typeof saved[field] === 'boolean') value[field] = saved[field]
				for (const field of ['kind', 'source', 'sort'] as const)
					if (typeof saved[field] === 'string') value[field] = saved[field]
				value.length = LENGTHS.find((length) => length === saved.length)
				value.progress = PROGRESSES.find(
					(progress) => progress === saved.progress,
				)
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

/** What a Subscriptions sort reads from a row: a Subscription, or a Topic's totals. */
export type SortKeys = {
	title: string
	unread: number
	/** Newest Post, as a time (0 without one). */
	latest: number
	/** When subscribed, as a time (the newest under a Topic). */
	subscribed: number
	/** Saved order in its level ("Organized list"). */
	position: number
	/** Breaks ties so the order is stable. */
	tie: string
}

export function feedSortKeys(feed: TimelineFeed, position = 0): SortKeys {
	return {
		title: feed.feedTitle ?? feed.rssLink,
		unread: feed.unreadCount,
		latest: date(feed.latestPostAt),
		subscribed: date(feed.subscribedAt),
		position,
		tie: feed.rssLink,
	}
}

/** Compares two rows by a saved sort choice; "Organized list" keeps the saved order. */
export function compareBy(sort: string) {
	const field = sort.split('-')[0]
	const order = (a: SortKeys, b: SortKeys): number => {
		if (field === 'alphabetical') return a.title.localeCompare(b.title)
		if (field === 'unread') return b.unread - a.unread
		if (field === 'subscribed') return b.subscribed - a.subscribed
		return b.latest - a.latest
	}
	return (a: SortKeys, b: SortKeys): number => {
		if (field === ORGANIZED_SORT)
			return a.position - b.position || a.tie.localeCompare(b.tie)
		return sortDirection(sort) * order(a, b) || a.tie.localeCompare(b.tie)
	}
}

/** A Subscription's title matches the search (case-insensitive). */
export function matchesSearch(feed: TimelineFeed, search: string): boolean {
	if (!search) return true
	return (
		feed.feedTitle?.toLocaleLowerCase().includes(search.toLocaleLowerCase()) ??
		false
	)
}

export function filterSources(feeds: TimelineFeed[], filter: Filters) {
	// A flat list has no saved order: "Organized list" reads as Newest posts.
	const sort = filter.sort === ORGANIZED_SORT ? 'publication' : filter.sort
	const compare = compareBy(sort)
	return feeds
		.filter(
			(feed) =>
				(!filter.unread || feed.unreadCount > 0) &&
				matchesSearch(feed, filter.search),
		)
		.sort((a, b) => compare(feedSortKeys(a), feedSortKeys(b)))
}

/**
 * Turning Show Topics off leaves "Organized list" for Newest posts; turning it
 * on again keeps the sort where it is.
 */
export function showTopicsChange(
	current: Pick<Filters, 'sort'>,
	showTopics: boolean,
): Partial<Filters> {
	if (!showTopics && current.sort === ORGANIZED_SORT)
		return { showTopics, sort: 'publication' }
	return { showTopics }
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

export type SortOption = {
	value: string
	label: string
	/** Not available now; `description` says why. */
	disabled?: boolean
	description?: string
}

/**
 * Each choice includes its direction; legacy reverse preferences migrate on
 * open. Subscriptions start with "Organized list", disabled in the flat list.
 */
export function sortOptions(
	scope: 'sources' | 'posts',
	view = '',
	options: { showTopics?: boolean } = {},
): SortOption[] {
	const flat = options.showTopics === false
	return scope === 'sources'
		? [
				{
					value: ORGANIZED_SORT,
					label: m.topics.organizedList,
					...(flat
						? { disabled: true, description: m.topics.organizedNeedsTopics }
						: {}),
				},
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

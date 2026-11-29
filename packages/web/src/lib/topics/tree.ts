import type { TimelineFeed, TopicNode, TopicTree } from '../api.ts'
import {
	compareBy,
	feedSortKeys,
	matchesSearch,
	ORGANIZED_SORT,
	type Filters,
	type SortKeys,
} from '../reader/filters.ts'
import type { KindFilter } from '../reader/href.ts'
import type { DropRow } from './drop.ts'
import { sourceKind } from '../reader/text.ts'

/** A Topic in the Subscriptions column, with the totals of everything shown under it. */
export type TopicRow = {
	type: 'topic'
	topic: TopicNode
	depth: number
	/** Unread Posts of every shown Subscription under the Topic. */
	unread: number
	expanded: boolean
	/** Something shows under it (a Topic or a Subscription). */
	hasChildren: boolean
}

export type SubscriptionRow = {
	type: 'subscription'
	feed: TimelineFeed
	depth: number
	topicId: string | null
	/** Names of its Topics from the root, for the flat list ("Tech › Programming"). */
	path: string[]
}

export type ColumnRow = TopicRow | SubscriptionRow

export const EMPTY_TREE: TopicTree = {
	revision: '',
	topics: [],
	subscriptions: [],
}

/** A Subscription the tree doesn't know yet (just added) sorts after the placed ones. */
const UNPLACED = Number.MAX_SAFE_INTEGER

/** The Topic and its parents, from the root down. */
export function topicPath(
	tree: TopicTree,
	topicId: string | null,
): TopicNode[] {
	const path: TopicNode[] = []
	let current = topicId
	while (current !== null && !path.some((topic) => topic.id === current)) {
		const topic = tree.topics.find((candidate) => candidate.id === current)
		if (!topic) break
		path.unshift(topic)
		current = topic.parentId
	}
	return path
}

/** The Topic and every Topic below it. */
export function subtreeIds(
	tree: { topics: readonly Pick<TopicNode, 'id' | 'parentId'>[] },
	topicId: string,
): Set<string> {
	const found = new Set([topicId])
	for (const id of found)
		for (const topic of tree.topics)
			if (topic.parentId === id) found.add(topic.id)
	return found
}

/** The Sources of every Subscription anywhere under the Topic. */
export function subscriptionsUnder(tree: TopicTree, topicId: string): string[] {
	const inside = subtreeIds(tree, topicId)
	return tree.subscriptions
		.filter((place) => place.topicId !== null && inside.has(place.topicId))
		.map((place) => place.rssLink)
}

/** What a Topic holds directly: the counts Delete Topic names. */
export function topicContents(tree: TopicTree, topicId: string) {
	return {
		topics: tree.topics.filter((topic) => topic.parentId === topicId).length,
		subscriptions: tree.subscriptions.filter(
			(place) => place.topicId === topicId,
		).length,
	}
}

function byPosition(a: { position: number }, b: { position: number }) {
	return a.position - b.position
}

/** Every Topic depth-first in the organized order, with its depth. */
export function topicOutline(
	tree: TopicTree,
	parentId: string | null = null,
	depth = 0,
): { topic: TopicNode; depth: number }[] {
	return tree.topics
		.filter((topic) => topic.parentId === parentId)
		.toSorted(byPosition)
		.flatMap((topic) => [
			{ topic, depth },
			...topicOutline(tree, topic.id, depth + 1),
		])
}

export type MoveItem =
	{ type: 'topic'; id: string } | { type: 'subscription'; rssLink: string }

export type MoveTarget = {
	/** The destination Topic; null for the root. */
	parentId: string | null
	/** A Topic's name; null for the root ("No Topic" or "Top level"). */
	name: string | null
	depth: number
	/** Where the item is now. */
	current: boolean
}

/**
 * Where "Move to…" can put an item: the root first, then every Topic in the
 * organized order. A Topic can't go inside itself or below itself.
 */
export function moveTargets(tree: TopicTree, item: MoveItem): MoveTarget[] {
	const here =
		item.type === 'topic'
			? (tree.topics.find((topic) => topic.id === item.id)?.parentId ?? null)
			: (tree.subscriptions.find((place) => place.rssLink === item.rssLink)
					?.topicId ?? null)
	const excluded =
		item.type === 'topic' ? subtreeIds(tree, item.id) : new Set<string>()
	return [
		{ parentId: null, name: null, depth: 0, current: here === null },
		...topicOutline(tree)
			.filter(({ topic }) => !excluded.has(topic.id))
			.map(({ topic, depth }) => ({
				parentId: topic.id,
				name: topic.name,
				depth,
				current: here === topic.id,
			})),
	]
}

export type ColumnInput = {
	/** Every active Subscription with live counts (before any filter). */
	feeds: TimelineFeed[]
	tree: TopicTree
	filters: Pick<Filters, 'search' | 'unread' | 'sort' | 'showTopics'>
	kind: KindFilter
	/** Topics the reader collapsed. */
	collapsed: ReadonlySet<string>
}

export type ColumnView = { rows: ColumnRow[]; subscriptionCount: number }

/**
 * The rows of the Subscriptions column. With Show Topics on it is the tree:
 * each level sorted on its own, Topics above Subscriptions, a Topic sorted by
 * the totals of everything under it. Filters (Unread only, the Kind tab,
 * search) hide what doesn't match and the Topics left empty; a search opens
 * the Topics of its matches. With Show Topics off it is a flat list where
 * each row carries its Topic path.
 */
export function columnView(input: ColumnInput): ColumnView {
	const { feeds, tree, filters, kind, collapsed } = input
	const search = filters.search.trim()
	const shown = feeds.filter(
		(feed) =>
			(kind === 'all' || sourceKind(feed.kind) === kind) &&
			(!filters.unread || feed.unreadCount > 0) &&
			matchesSearch(feed, search),
	)
	const places = new Map(
		tree.subscriptions.map((place) => [place.rssLink, place]),
	)
	const known = new Set(tree.topics.map((topic) => topic.id))
	const placeOf = (feed: TimelineFeed) => {
		const place = places.get(feed.rssLink)
		if (!place || (place.topicId !== null && !known.has(place.topicId)))
			return { topicId: null, position: UNPLACED }
		return place
	}

	if (!filters.showTopics) {
		// The flat list has no saved order: "Organized list" reads as Newest posts.
		const compare = compareBy(
			filters.sort === ORGANIZED_SORT ? 'publication' : filters.sort,
		)
		const rows = shown
			.toSorted((a, b) => compare(feedSortKeys(a), feedSortKeys(b)))
			.map((feed): ColumnRow => {
				const { topicId } = placeOf(feed)
				return {
					type: 'subscription',
					feed,
					depth: 0,
					topicId,
					path: topicPath(tree, topicId).map((topic) => topic.name),
				}
			})
		return { rows, subscriptionCount: shown.length }
	}

	const filtered = !!search || filters.unread || kind !== 'all'
	const compare = compareBy(filters.sort)
	const matching = new Set(shown.map(({ rssLink }) => rssLink))
	const topicsByParent = new Map<string | null, TopicNode[]>()
	for (const topic of tree.topics) {
		const group = topicsByParent.get(topic.parentId)
		if (group) group.push(topic)
		else topicsByParent.set(topic.parentId, [topic])
	}
	const feedsByParent = new Map<
		string | null,
		{ feed: TimelineFeed; keys: SortKeys }[]
	>()
	for (const feed of feeds) {
		const { topicId, position } = placeOf(feed)
		const group = feedsByParent.get(topicId)
		const entry = { feed, keys: feedSortKeys(feed, position) }
		if (group) group.push(entry)
		else feedsByParent.set(topicId, [entry])
	}
	type Level = { rows: ColumnRow[]; keys: SortKeys; count: number }

	const level = (parentId: string | null, depth: number): Level => {
		const topics = (topicsByParent.get(parentId) ?? []).map((topic) => ({
			topic,
			inner: level(topic.id, depth + 1),
		}))
		const subscriptions = feedsByParent.get(parentId) ?? []
		const visibleTopics = topics.filter(
			({ inner }) => !filtered || inner.count > 0,
		)
		const visibleSubscriptions = subscriptions.filter(({ feed }) =>
			matching.has(feed.rssLink),
		)
		const topicKeys = (topic: TopicNode, inner: Level): SortKeys => ({
			...inner.keys,
			title: topic.name,
			position: topic.position,
			tie: topic.id,
		})
		const rows: ColumnRow[] = []
		for (const { topic, inner } of visibleTopics.toSorted((a, b) =>
			compare(topicKeys(a.topic, a.inner), topicKeys(b.topic, b.inner)),
		)) {
			const expanded = !!search || !collapsed.has(topic.id)
			rows.push({
				type: 'topic',
				topic,
				depth,
				unread: inner.keys.unread,
				expanded,
				hasChildren: inner.rows.length > 0,
			})
			if (expanded) rows.push(...inner.rows)
		}
		for (const { feed } of visibleSubscriptions.toSorted((a, b) =>
			compare(a.keys, b.keys),
		))
			rows.push({
				type: 'subscription',
				feed,
				depth,
				topicId: parentId,
				path: [],
			})
		const all = [
			...topics.map(({ inner }) => inner.keys),
			...subscriptions.map(({ keys }) => keys),
		]
		return {
			rows,
			count:
				visibleSubscriptions.length +
				topics.reduce((total, { inner }) => total + inner.count, 0),
			keys: {
				title: '',
				unread: all.reduce((total, keys) => total + keys.unread, 0),
				latest: Math.max(0, ...all.map((keys) => keys.latest)),
				subscribed: Math.max(0, ...all.map((keys) => keys.subscribed)),
				position: 0,
				tie: '',
			},
		}
	}
	return { rows: level(null, 0).rows, subscriptionCount: shown.length }
}

/** The Subscriptions in the column's order, for the next and previous Subscription keys. */
export function shownFeeds(rows: readonly ColumnRow[]): TimelineFeed[] {
	return rows.flatMap((row) => (row.type === 'subscription' ? [row.feed] : []))
}

/** A column row's stable key. */
export function columnRowKey(row: ColumnRow): string {
	return row.type === 'topic'
		? `topic:${row.topic.id}`
		: `feed:${row.feed.rssLink}`
}

/** A column row as drag and drop sees it: its level and saved index. */
export function columnDropRow(
	row: ColumnRow,
	tree: Pick<TopicTree, 'subscriptions'>,
): DropRow {
	if (row.type === 'topic')
		return {
			type: 'topic',
			id: row.topic.id,
			parentId: row.topic.parentId,
			index: row.topic.position,
		}
	const place = tree.subscriptions.find(
		(entry) => entry.rssLink === row.feed.rssLink,
	)
	return {
		type: 'subscription',
		rssLink: row.feed.rssLink,
		parentId: row.topicId,
		index: place?.position ?? UNPLACED,
	}
}

/**
 * Where a New Topic field goes in a list of rows (each row's Topic id, or null
 * for a Subscription): -1 first in the list (root), the index of the parent's
 * row to follow it, or null when nothing is being created.
 */
export function newTopicSlot(
	rowTopicIds: readonly (string | null)[],
	editing: { mode: string; parentId?: string | null } | null,
): number | null {
	if (editing?.mode !== 'create') return null
	if (!editing.parentId) return -1
	const index = rowTopicIds.indexOf(editing.parentId)
	return index === -1 ? -1 : index
}

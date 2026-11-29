import type {
	TimelineFeed,
	TopicDestination,
	TopicStructure,
	TopicTree,
} from '../api.ts'
import type { DropRow } from './drop.ts'
import { topicOutline, type MoveItem, type MoveTarget } from './tree.ts'

export type DraftTopic = {
	id: string
	parentId: string | null
	name: string
	/** Created in this draft; its id is a placeholder until Save. */
	isNew: boolean
}

export type DraftSubscription = { rssLink: string; topicId: string | null }

/** A Topic deleted in the draft, with what it lifted, so Restore can put it back. */
export type DeletedTopic = {
	topic: DraftTopic
	/** Its index among the draft's Topics when it was deleted. */
	at: number
	/** Lifted Topics and Subscriptions that the reader hasn't moved since. */
	topicIds: string[]
	rssLinks: string[]
}

/**
 * The structure dialog's draft: every Topic and Subscription in the order to
 * keep (each level reads in array order, Topics before Subscriptions), the
 * Topics it deletes, and what the reader moved. Nothing reaches the server
 * before Save.
 */
export type StructureDraft = {
	original: TopicTree
	topics: DraftTopic[]
	subscriptions: DraftSubscription[]
	deleted: DeletedTopic[]
	/** Items the reader moved (`topic:<id>` or `subscription:<link>`). */
	moved: ReadonlySet<string>
	/** Numbers placeholder ids of new Topics. */
	created: number
}

const key = (item: MoveItem) =>
	item.type === 'topic' ? `topic:${item.id}` : `subscription:${item.rssLink}`

/** A draft of the current structure; Subscriptions the tree doesn't know yet start at the root. */
export function createDraft(
	tree: TopicTree,
	feeds: readonly Pick<TimelineFeed, 'rssLink'>[],
): StructureDraft {
	const topics = topicOutline(tree).map(({ topic }) => ({
		id: topic.id,
		parentId: topic.parentId,
		name: topic.name,
		isNew: false,
	}))
	const order = new Map(topics.map((topic, index) => [topic.id, index]))
	const followed = new Set(feeds.map((feed) => feed.rssLink))
	const placed = tree.subscriptions
		.filter((place) => followed.has(place.rssLink))
		.toSorted(
			(a, b) =>
				(a.topicId === null ? -1 : order.get(a.topicId)!) -
					(b.topicId === null ? -1 : order.get(b.topicId)!) ||
				a.position - b.position,
		)
		.map(({ rssLink, topicId }) => ({ rssLink, topicId }))
	const known = new Set(placed.map((place) => place.rssLink))
	return {
		original: tree,
		topics,
		subscriptions: [
			...placed,
			...feeds
				.filter((feed) => !known.has(feed.rssLink))
				.map((feed) => ({ rssLink: feed.rssLink, topicId: null })),
		],
		deleted: [],
		moved: new Set(),
		created: 0,
	}
}

/** Puts `item` at `index` among the members of its level (the end without an index). */
function insertInLevel<T>(
	list: readonly T[],
	item: T,
	inLevel: (entry: T) => boolean,
	index: number | undefined,
): T[] {
	const rest = [...list]
	const level = rest.filter(inLevel)
	const before = index === undefined ? undefined : level[Math.max(0, index)]
	if (before !== undefined) {
		rest.splice(rest.indexOf(before), 0, item)
		return rest
	}
	const last = level.at(-1)
	rest.splice(
		last === undefined ? rest.length : rest.indexOf(last) + 1,
		0,
		item,
	)
	return rest
}

/** A new Topic at the end of its level. */
export function addTopic(
	draft: StructureDraft,
	parentId: string | null,
	name: string,
): { draft: StructureDraft; id: string } {
	const id = `new-${draft.created + 1}`
	const topic: DraftTopic = { id, parentId, name, isNew: true }
	return {
		id,
		draft: {
			...draft,
			created: draft.created + 1,
			topics: insertInLevel(
				draft.topics,
				topic,
				(entry) => entry.parentId === parentId,
				undefined,
			),
		},
	}
}

export function renameTopic(
	draft: StructureDraft,
	id: string,
	name: string,
): StructureDraft {
	const trimmed = name.trim()
	if (!trimmed) return draft
	return {
		...draft,
		topics: draft.topics.map((topic) =>
			topic.id === id ? { ...topic, name: trimmed } : topic,
		),
	}
}

/** The Topic and every Topic below it in the draft. */
function insideOf(draft: StructureDraft, id: string): Set<string> {
	const found = new Set([id])
	for (const current of found)
		for (const topic of draft.topics)
			if (topic.parentId === current) found.add(topic.id)
	return found
}

function forgetLiftedItem(
	deleted: DeletedTopic[],
	item: MoveItem,
): DeletedTopic[] {
	return deleted.map((entry) => {
		if (item.type === 'topic' && entry.topicIds.includes(item.id))
			return {
				...entry,
				topicIds: entry.topicIds.filter((id) => id !== item.id),
			}
		if (item.type === 'subscription' && entry.rssLinks.includes(item.rssLink))
			return {
				...entry,
				rssLinks: entry.rssLinks.filter((rssLink) => rssLink !== item.rssLink),
			}
		return entry
	})
}

/** Moves a Topic (with what it holds) or a Subscription; never a Topic into itself. */
export function moveItem(
	draft: StructureDraft,
	item: MoveItem,
	to: TopicDestination,
): StructureDraft {
	const moved = new Set(draft.moved).add(key(item))
	if (item.type === 'topic') {
		const topic = draft.topics.find((entry) => entry.id === item.id)
		if (!topic) return draft
		if (to.parentId !== null && insideOf(draft, item.id).has(to.parentId))
			return draft
		return {
			...draft,
			moved,
			deleted: forgetLiftedItem(draft.deleted, item),
			topics: insertInLevel(
				draft.topics.filter((entry) => entry.id !== item.id),
				{ ...topic, parentId: to.parentId },
				(entry) => entry.parentId === to.parentId,
				to.index,
			),
		}
	}
	const place = draft.subscriptions.find(
		(entry) => entry.rssLink === item.rssLink,
	)
	if (!place) return draft
	return {
		...draft,
		moved,
		deleted: forgetLiftedItem(draft.deleted, item),
		subscriptions: insertInLevel(
			draft.subscriptions.filter((entry) => entry.rssLink !== item.rssLink),
			{ ...place, topicId: to.parentId },
			(entry) => entry.topicId === to.parentId,
			to.index,
		),
	}
}

/**
 * Deletes a Topic in the draft: its Topics take its place and its
 * Subscriptions follow its parent's, as Save will do. A new Topic just goes.
 */
export function deleteTopic(draft: StructureDraft, id: string): StructureDraft {
	const at = draft.topics.findIndex((topic) => topic.id === id)
	const topic = draft.topics[at]
	if (!topic) return draft
	const topicIds = draft.topics
		.filter((entry) => entry.parentId === id)
		.map((entry) => entry.id)
	const rssLinks = draft.subscriptions
		.filter((entry) => entry.topicId === id)
		.map((entry) => entry.rssLink)
	// Its Topics take its place in the level, in their order.
	const topics = draft.topics.flatMap((entry, index) => {
		if (index === at)
			return draft.topics
				.filter((child) => child.parentId === id)
				.map((child) => ({ ...child, parentId: topic.parentId }))
		return entry.parentId === id ? [] : [entry]
	})
	const stay = draft.subscriptions.filter((entry) => entry.topicId !== id)
	let subscriptions = stay
	for (const rssLink of rssLinks)
		subscriptions = insertInLevel(
			subscriptions,
			{ rssLink, topicId: topic.parentId },
			(entry) => entry.topicId === topic.parentId,
			undefined,
		)
	return {
		...draft,
		topics,
		subscriptions,
		deleted: topic.isNew
			? draft.deleted
			: [...draft.deleted, { topic, at, topicIds, rssLinks }],
	}
}

/**
 * Restore: the Topic comes back to its place (the root when its parent is
 * gone) with what it held that hasn't moved since.
 */
export function restoreTopic(
	draft: StructureDraft,
	id: string,
): StructureDraft {
	const entry = draft.deleted.find((deleted) => deleted.topic.id === id)
	if (!entry) return draft
	const parentId =
		entry.topic.parentId !== null &&
		draft.topics.some((topic) => topic.id === entry.topic.parentId)
			? entry.topic.parentId
			: null
	const topics = [...draft.topics]
	topics.splice(Math.min(entry.at, topics.length), 0, {
		...entry.topic,
		parentId,
	})
	const back = (itemParent: string | null) => itemParent === parentId
	return {
		...draft,
		deleted: draft.deleted.filter((deleted) => deleted !== entry),
		topics: topics.map((topic) =>
			entry.topicIds.includes(topic.id) && back(topic.parentId)
				? { ...topic, parentId: id }
				: topic,
		),
		subscriptions: draft.subscriptions.map((place) =>
			entry.rssLinks.includes(place.rssLink) && back(place.topicId)
				? { ...place, topicId: id }
				: place,
		),
	}
}

export type DraftTag = 'new' | 'renamed' | 'moved'

export type DraftRow =
	| {
			type: 'topic'
			id: string
			name: string
			parentId: string | null
			depth: number
			/** Index among the Topics of its level. */
			index: number
			/** Topics in its level. */
			siblings: number
			hasChildren: boolean
			tag: DraftTag | null
	  }
	| {
			type: 'subscription'
			rssLink: string
			parentId: string | null
			depth: number
			index: number
			siblings: number
			tag: DraftTag | null
	  }

/** The draft as tree rows, depth-first; collapsed Topics hide what they hold. */
export function draftRows(
	draft: StructureDraft,
	collapsed: ReadonlySet<string> = new Set(),
): DraftRow[] {
	const originalTopic = new Map(draft.original.topics.map((t) => [t.id, t]))
	const originalPlace = new Map(
		draft.original.subscriptions.map((p) => [p.rssLink, p.topicId]),
	)
	const level = (parentId: string | null, depth: number): DraftRow[] => {
		const topics = draft.topics.filter((topic) => topic.parentId === parentId)
		const subscriptions = draft.subscriptions.filter(
			(place) => place.topicId === parentId,
		)
		return [
			...topics.flatMap((topic, index): DraftRow[] => {
				const before = originalTopic.get(topic.id)
				const tag: DraftTag | null = topic.isNew
					? 'new'
					: before && before.parentId !== topic.parentId
						? 'moved'
						: draft.moved.has(`topic:${topic.id}`)
							? 'moved'
							: before && before.name !== topic.name
								? 'renamed'
								: null
				const inner = level(topic.id, depth + 1)
				return [
					{
						type: 'topic',
						id: topic.id,
						name: topic.name,
						parentId,
						depth,
						index,
						siblings: topics.length,
						hasChildren: inner.length > 0,
						tag,
					},
					...(collapsed.has(topic.id) ? [] : inner),
				]
			}),
			...subscriptions.map((place, index): DraftRow => ({
				type: 'subscription',
				rssLink: place.rssLink,
				parentId,
				depth,
				index,
				siblings: subscriptions.length,
				tag:
					(originalPlace.get(place.rssLink) ?? null) !== place.topicId ||
					draft.moved.has(`subscription:${place.rssLink}`)
						? 'moved'
						: null,
			})),
		]
	}
	return level(null, 0)
}

/** How many changes Save would apply: new, renamed, moved and deleted items. */
export function changeCount(draft: StructureDraft): number {
	return (
		draftRows(draft).filter((row) => row.tag !== null).length +
		draft.deleted.length
	)
}

/** Topic names Save would delete. */
export function deletedNames(draft: StructureDraft): string[] {
	return draft.deleted.map((entry) => entry.topic.name)
}

/** The draft as Save sends it: every Topic that stays and every Subscription, in order. */
export function toStructure(draft: StructureDraft): TopicStructure {
	return {
		revision: draft.original.revision,
		topics: draft.topics.map(({ id, parentId, name }) => ({
			id,
			parentId,
			name,
		})),
		subscriptions: draft.subscriptions.map(({ rssLink, topicId }) => ({
			rssLink,
			topicId,
		})),
		deletedTopicIds: draft.deleted.map((entry) => entry.topic.id),
	}
}

/** A dialog row as drag and drop sees it. */
export function dropRow(row: DraftRow): DropRow {
	return row.type === 'topic'
		? { type: 'topic', id: row.id, parentId: row.parentId, index: row.index }
		: {
				type: 'subscription',
				rssLink: row.rssLink,
				parentId: row.parentId,
				index: row.index,
			}
}

/** Move to… inside the draft: the root, then every Topic not inside the row, depth-first. */
export function draftMoveTargets(
	draft: StructureDraft,
	row: DraftRow,
): MoveTarget[] {
	const inside = row.type === 'topic' ? insideOf(draft, row.id) : new Set()
	const outline = (parentId: string | null, depth: number): MoveTarget[] =>
		draft.topics
			.filter((topic) => topic.parentId === parentId && !inside.has(topic.id))
			.flatMap((topic) => [
				{
					parentId: topic.id,
					name: topic.name,
					depth,
					current: row.parentId === topic.id,
				},
				...outline(topic.id, depth + 1),
			])
	return [
		{ parentId: null, name: null, depth: 0, current: row.parentId === null },
		...outline(null, 0),
	]
}

/** A dialog row's stable key. */
export function draftRowKey(row: DraftRow): string {
	return row.type === 'topic' ? `topic:${row.id}` : `feed:${row.rssLink}`
}

/** What a dialog row or a dragged row moves. */
export function moveItemOf(row: DraftRow | DropRow): MoveItem {
	return row.type === 'topic'
		? { type: 'topic', id: row.id }
		: { type: 'subscription', rssLink: row.rssLink }
}

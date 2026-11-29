import type { TopicDestination, TopicTree } from '../api.ts'
import { subtreeIds } from './tree.ts'

/** Where a drag ends on a row: the line above it, inside it (a Topic), or the line below it. */
export type DropZone = 'before' | 'into' | 'after'

/** A row as drag and drop sees it: what it is, its level and its index there. */
export type DropRow =
	| { type: 'topic'; id: string; parentId: string | null; index: number }
	| {
			type: 'subscription'
			rssLink: string
			parentId: string | null
			index: number
	  }

/** The zone under the pointer: a Topic takes the middle of its row, a Subscription splits in two. */
export function dropZone(
	type: DropRow['type'],
	offsetY: number,
	height: number,
): DropZone {
	const ratio = height > 0 ? offsetY / height : 0.5
	if (type === 'topic') {
		if (ratio < 0.25) return 'before'
		if (ratio > 0.75) return 'after'
		return 'into'
	}
	return ratio < 0.5 ? 'before' : 'after'
}

/**
 * Where a dragged row lands: inside a Topic, or at a place in a level. Topics
 * stay above Subscriptions, so a Topic dropped by a Subscription goes to the
 * end of that level's Topics and a Subscription dropped by a Topic to the
 * start of its Subscriptions. Null when the drop changes nothing or would put
 * a Topic inside itself. The index counts the level without the dragged row.
 */
export function dropDestination(
	tree: Pick<TopicTree, 'topics'>,
	dragged: DropRow,
	target: DropRow,
	zone: DropZone,
): TopicDestination | null {
	const inside =
		dragged.type === 'topic'
			? subtreeIds({ topics: tree.topics, subscriptions: [] }, dragged.id)
			: new Set<string>()
	const destination = place(dragged, target, zone)
	if (destination.parentId !== null && inside.has(destination.parentId))
		return null
	if (destination.index === undefined) {
		if (zone === 'into' || destination.parentId !== dragged.parentId)
			return destination
		return dragged.type === target.type ? null : destination
	}
	let index = destination.index
	if (
		dragged.type === target.type &&
		destination.parentId === dragged.parentId &&
		dragged.index < index
	)
		index -= 1
	if (destination.parentId === dragged.parentId && index === dragged.index)
		return null
	return { parentId: destination.parentId, index }
}

function place(
	dragged: DropRow,
	target: DropRow,
	zone: DropZone,
): TopicDestination {
	if (target.type === 'topic' && zone === 'into') return { parentId: target.id }
	if (dragged.type !== target.type)
		return dragged.type === 'topic'
			? { parentId: target.parentId }
			: { parentId: target.parentId, index: 0 }
	return {
		parentId: target.parentId,
		index: zone === 'after' ? target.index + 1 : target.index,
	}
}

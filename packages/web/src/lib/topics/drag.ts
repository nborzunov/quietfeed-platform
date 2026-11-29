import { writable } from 'svelte/store'
import type { TopicDestination, TopicNode } from '../api.ts'
import {
	dropDestination,
	dropZone,
	type DropRow,
	type DropZone,
} from './drop.ts'

export type DragView = {
	/** The row being dragged. */
	dragging: DropRow | null
	/** The row under the pointer (by key) and where the drop would land. */
	hover: { key: string; zone: DropZone } | null
}

/**
 * Drag and drop in a Topic tree (the Subscriptions column and the structure
 * dialog): which row moves, where it would land, and the move a drop makes.
 * Components pass pointer positions and render the markers.
 */
export function createTreeDrag(options: {
	tree: () => { topics: readonly Pick<TopicNode, 'id' | 'parentId'>[] }
	/** The order is the saved one: a drop between rows sets the place. Otherwise it only picks the level. */
	ordered: () => boolean
	onMove: (dragged: DropRow, to: TopicDestination) => void
}) {
	const state = writable<DragView>({ dragging: null, hover: null })
	let current: DragView = { dragging: null, hover: null }
	state.subscribe((value) => {
		current = value
	})
	const reset = () => state.set({ dragging: null, hover: null })

	return {
		subscribe: state.subscribe,
		start(row: DropRow) {
			state.set({ dragging: row, hover: null })
		},
		/** The pointer is over a row; false when nothing is being dragged. */
		over(row: DropRow, key: string, offsetY: number, height: number): boolean {
			if (!current.dragging) return false
			let zone = dropZone(row.type, offsetY, height)
			if (!options.ordered() && zone !== 'into')
				zone = row.type === 'topic' ? 'into' : 'after'
			state.set({ ...current, hover: { key, zone } })
			return true
		},
		/** The pointer is over the list itself (below the rows): a drop there goes to the root. */
		overList(): boolean {
			if (!current.dragging) return false
			state.set({ ...current, hover: null })
			return true
		},
		/** Drops on a row, or on the list (null) to move to the root. */
		drop(target: DropRow | null) {
			const { dragging, hover } = current
			reset()
			if (!dragging) return
			if (!target) {
				if (dragging.parentId !== null)
					options.onMove(dragging, { parentId: null })
				return
			}
			const destination = dropDestination(
				options.tree(),
				dragging,
				target,
				hover?.zone ?? 'after',
			)
			if (!destination) return
			const ordered = options.ordered()
			if (!ordered && destination.parentId === dragging.parentId) return
			options.onMove(
				dragging,
				ordered ? destination : { parentId: destination.parentId },
			)
		},
		end: reset,
	}
}

export type TreeDrag = ReturnType<typeof createTreeDrag>

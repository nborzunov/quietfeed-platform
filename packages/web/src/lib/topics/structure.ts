import { writable } from 'svelte/store'
import type {
	TimelineFeed,
	TopicDestination,
	TopicStructure,
	TopicTree,
} from '../api.ts'
import {
	addTopic,
	changeCount,
	createDraft,
	deleteTopic,
	moveItem,
	renameTopic,
	restoreTopic,
	toStructure,
	type StructureDraft,
} from './draft.ts'
import type { MoveItem } from './tree.ts'

export type StructureView = {
	/** The draft while the dialog is open. */
	draft: StructureDraft | null
	/** Topics collapsed in the dialog's tree. */
	collapsed: ReadonlySet<string>
	/** The Topic the dialog opened on (Edit structure…), shown selected. */
	selected: string | null
	editing:
		| { mode: 'rename'; id: string }
		| { mode: 'create'; parentId: string | null }
		| null
	/** The confirmation on top: discard unsaved changes, or Save that deletes Topics. */
	confirm: 'discard' | 'delete' | null
}

type StructureEffects = {
	/** Sends the draft; true when the server took it (the dialog then closes). */
	save: (structure: TopicStructure) => Promise<boolean>
	/** Closes the dialog without saving. */
	close: () => void
}

const closed = (): StructureView => ({
	draft: null,
	collapsed: new Set(),
	selected: null,
	editing: null,
	confirm: null,
})

/**
 * The structure dialog: a draft of the Topics and Subscriptions that Save
 * sends as a whole. Cancel with changes asks before discarding them, and Save
 * asks first when the draft deletes Topics.
 */
export function createStructureDialog(effects: StructureEffects) {
	const state = writable(closed())
	let current = closed()
	state.subscribe((value) => {
		current = value
	})
	const update = (patch: Partial<StructureView>) =>
		state.update((value) => ({ ...value, ...patch }))
	const edit = (change: (draft: StructureDraft) => StructureDraft) => {
		if (current.draft) update({ draft: change(current.draft) })
	}

	function toggle(id: string) {
		const collapsed = new Set(current.collapsed)
		if (collapsed.has(id)) collapsed.delete(id)
		else collapsed.add(id)
		update({ collapsed })
	}

	function save() {
		const draft = current.draft
		update({ confirm: null })
		if (draft) void effects.save(toStructure(draft))
	}

	return {
		subscribe: state.subscribe,
		start(
			tree: TopicTree,
			feeds: readonly Pick<TimelineFeed, 'rssLink'>[],
			selected: string | null,
		) {
			state.set({ ...closed(), draft: createDraft(tree, feeds), selected })
		},
		/** The dialog closed (after Save or a confirmed discard). */
		reset() {
			state.set(closed())
		},
		toggle,
		startCreate(parentId: string | null) {
			update({ editing: { mode: 'create', parentId } })
			if (parentId && current.collapsed.has(parentId)) toggle(parentId)
		},
		startRename(id: string) {
			update({ editing: { mode: 'rename', id } })
		},
		cancelEdit() {
			update({ editing: null })
		},
		submitName(name: string) {
			const editing = current.editing
			const draft = current.draft
			update({ editing: null })
			if (!editing || !draft || !name.trim()) return
			if (editing.mode === 'rename') {
				update({ draft: renameTopic(draft, editing.id, name) })
				return
			}
			const created = addTopic(draft, editing.parentId, name.trim())
			update({ draft: created.draft, selected: created.id })
		},
		move(item: MoveItem, to: TopicDestination) {
			edit((draft) => moveItem(draft, item, to))
		},
		remove(id: string) {
			edit((draft) => deleteTopic(draft, id))
		},
		restore(id: string) {
			edit((draft) => restoreTopic(draft, id))
		},
		/** Cancel, the close action or Esc: asks first when there are changes. */
		requestClose() {
			if (current.draft && changeCount(current.draft) > 0) {
				update({ confirm: 'discard' })
				return
			}
			effects.close()
		},
		discard() {
			update({ confirm: null })
			effects.close()
		},
		keepEditing() {
			update({ confirm: null })
		},
		/** Save: asks first when the draft deletes Topics. */
		requestSave() {
			const draft = current.draft
			if (!draft || changeCount(draft) === 0) return
			if (draft.deleted.length > 0) {
				update({ confirm: 'delete' })
				return
			}
			save()
		},
		confirmSave: save,
	}
}

export type StructureDialog = ReturnType<typeof createStructureDialog>

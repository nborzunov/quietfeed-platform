import { writable } from 'svelte/store'
import { toasts } from '../toasts/toasts.ts'
import { messages as m } from '../i18n/en.ts'
import * as api from '../api.ts'
import type {
	TopicDestination,
	TopicNode,
	TopicStructure,
	TopicTree,
} from '../api.ts'
import { EMPTY_TREE } from './tree.ts'

/** A name edited in place: a Topic's new name, or a new Topic (optionally for a Subscription). */
export type TopicEditing =
	| { mode: 'rename'; topicId: string }
	| {
			mode: 'create'
			parentId: string | null
			/** "New Topic…" from a Subscription's Move to…: it moves into the new Topic. */
			rssLink?: string
	  }

export type TopicsView = {
	tree: TopicTree
	/** Topics the reader collapsed in the column (remembered in the browser). */
	collapsed: ReadonlySet<string>
	/** A change is on its way to the server. */
	saving: boolean
	/** Why the last change failed. */
	message: string
	editing: TopicEditing | null
	/** The Topic whose Delete waits for confirmation. */
	deleting: TopicNode | null
	/** The structure dialog, with the Topic it opened on. */
	structure: { open: boolean; focusTopicId: string | null }
}

type TopicEffects = {
	createTopic: typeof api.createTopic
	renameTopic: typeof api.renameTopic
	moveTopic: typeof api.moveTopic
	moveSubscription: typeof api.moveSubscriptionToTopic
	deleteTopic: typeof api.deleteTopic
	saveStructure: typeof api.saveTopicStructure
	storage: () => Pick<Storage, 'getItem' | 'setItem'>
	/** The structure changed on the server (the open Topic's list may differ). */
	onChanged: (tree: TopicTree) => void
}

const initial = (): TopicsView => ({
	tree: EMPTY_TREE,
	collapsed: new Set(),
	saving: false,
	message: '',
	editing: null,
	deleting: null,
	structure: { open: false, focusTopicId: null },
})

/**
 * The reader's Topics: the tree from the server, which Topics are collapsed,
 * and every change to them (in-place names, Move to…, drag and drop, Delete
 * after its confirmation and the structure dialog's Save). Each change answers
 * with the whole tree, which replaces the one shown.
 */
export function createTopicState(effects: Partial<TopicEffects> = {}) {
	const deps: TopicEffects = {
		createTopic: api.createTopic,
		renameTopic: api.renameTopic,
		moveTopic: api.moveTopic,
		moveSubscription: api.moveSubscriptionToTopic,
		deleteTopic: api.deleteTopic,
		saveStructure: api.saveTopicStructure,
		storage: () => localStorage,
		onChanged: () => {},
		...effects,
	}
	const state = writable(initial())
	let current = initial()
	state.subscribe((value) => {
		current = value
	})
	const update = (patch: Partial<TopicsView>) =>
		state.update((value) => ({ ...value, ...patch }))
	let collapsedKey = ''
	let accountGeneration = 0

	function saveCollapsed(collapsed: ReadonlySet<string>) {
		try {
			deps.storage().setItem(collapsedKey, JSON.stringify([...collapsed]))
		} catch {
			/* Storage is optional. */
		}
	}

	/** Opens Topics (a row's parents), so a row inside them shows. */
	function reveal(topicIds: readonly string[]) {
		if (!topicIds.some((id) => current.collapsed.has(id))) return
		const collapsed = new Set(current.collapsed)
		for (const id of topicIds) collapsed.delete(id)
		update({ collapsed })
		saveCollapsed(collapsed)
	}

	/** Sends one change; the answer replaces the tree. False when it failed. */
	async function change(send: () => Promise<TopicTree>): Promise<boolean> {
		if (current.saving) return false
		const generation = accountGeneration
		update({ saving: true, message: '' })
		try {
			const tree = await send()
			if (generation !== accountGeneration) return false
			update({ tree, saving: false })
			deps.onChanged(tree)
			return true
		} catch (error) {
			if (generation !== accountGeneration) return false
			const message = api.errorMessage(error)
			update({ saving: false, message })
			// The structure dialog shows its own failure; anything else is a toast.
			if (!current.structure.open) toasts.error(message)
			return false
		}
	}

	return {
		subscribe: state.subscribe,
		/** Reads the account's collapsed Topics from this browser. */
		open(userId: string | null): boolean {
			const key = userId === null ? '' : `reader:${userId}:topics:collapsed`
			if (key === collapsedKey) return false
			collapsedKey = key
			accountGeneration += 1
			let collapsed = new Set<string>()
			try {
				const saved = key ? JSON.parse(deps.storage().getItem(key) ?? '[]') : []
				if (Array.isArray(saved))
					collapsed = new Set(
						saved.filter((id): id is string => typeof id === 'string'),
					)
			} catch {
				/* Storage is optional. */
			}
			state.set({ ...initial(), collapsed })
			return true
		},
		/** The tree the page loaded. */
		load(tree: TopicTree) {
			if (!current.saving) update({ tree })
		},
		/** The chevron: expands or collapses a Topic. */
		toggle(topicId: string) {
			const collapsed = new Set(current.collapsed)
			if (collapsed.has(topicId)) collapsed.delete(topicId)
			else collapsed.add(topicId)
			update({ collapsed })
			saveCollapsed(collapsed)
		},
		reveal,
		startCreate(parentId: string | null, rssLink?: string) {
			update({
				editing: { mode: 'create', parentId, ...(rssLink ? { rssLink } : {}) },
				message: '',
			})
			if (parentId) reveal([parentId])
		},
		startRename(topicId: string) {
			update({ editing: { mode: 'rename', topicId }, message: '' })
		},
		cancelEdit() {
			update({ editing: null })
		},
		/** Enter in the name field: creates or renames. An empty new name cancels. */
		async submitName(name: string) {
			const editing = current.editing
			if (!editing) return
			const trimmed = name.trim()
			if (editing.mode === 'rename') {
				const topic = current.tree.topics.find((t) => t.id === editing.topicId)
				if (!trimmed || trimmed === topic?.name) {
					update({ editing: null })
					return
				}
				if (await change(() => deps.renameTopic(editing.topicId, trimmed)))
					update({ editing: null })
				return
			}
			if (!trimmed) {
				update({ editing: null })
				return
			}
			const created = await change(() =>
				deps.createTopic({
					name: trimmed,
					parentId: editing.parentId,
					rssLink: editing.rssLink,
				}),
			)
			if (!created) return
			update({ editing: null })
		},
		moveTopic(topicId: string, to: TopicDestination) {
			return change(() => deps.moveTopic(topicId, to))
		},
		moveSubscription(rssLink: string, to: TopicDestination) {
			return change(() => deps.moveSubscription(rssLink, to))
		},
		/** Delete Topic from a row menu: asks first. */
		requestDelete(topicId: string) {
			const topic = current.tree.topics.find((t) => t.id === topicId)
			if (topic) update({ deleting: topic, message: '' })
		},
		cancelDelete() {
			update({ deleting: null })
		},
		/** Deletes the Topic: what it holds moves up one level and stays subscribed. */
		async confirmDelete() {
			const topic = current.deleting
			if (!topic) return
			update({ deleting: null })
			if (await change(() => deps.deleteTopic(topic.id)))
				toasts.success(m.toast.topicDeleted(topic.name))
		},
		/** Organize… (no Topic) or a Topic's Edit structure…. */
		openStructure(focusTopicId: string | null = null) {
			update({ structure: { open: true, focusTopicId }, message: '' })
		},
		closeStructure() {
			update({ structure: { open: false, focusTopicId: null } })
		},
		/** The structure dialog's Save; it closes when the server took it. */
		async saveStructure(structure: TopicStructure) {
			const saved = await change(() => deps.saveStructure(structure))
			if (saved) {
				update({ structure: { open: false, focusTopicId: null } })
				toasts.success(m.toast.structureSaved)
			}
			return saved
		},
		dismissMessage() {
			update({ message: '' })
		},
	}
}

export type TopicState = ReturnType<typeof createTopicState>

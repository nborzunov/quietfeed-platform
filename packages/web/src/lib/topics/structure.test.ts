import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import type { TopicStructure, TopicTree } from '../api.ts'
import { createStructureDialog } from './structure.ts'

const tree: TopicTree = {
	revision: 'fixture',
	topics: [{ id: 'tech', parentId: null, name: 'Tech', position: 0 }],
	subscriptions: [{ rssLink: 'a', topicId: 'tech', position: 0 }],
}

function dialog() {
	const saved: TopicStructure[] = []
	let closes = 0
	const structure = createStructureDialog({
		save: async (draft) => {
			saved.push(draft)
			return true
		},
		close: () => closes++,
	})
	structure.start(tree, [{ rssLink: 'a' }], 'tech')
	return { structure, saved, closes: () => closes }
}

test('Cancel without changes closes at once; with changes it asks first', () => {
	const { structure, closes } = dialog()
	structure.requestClose()
	assert.equal(closes(), 1)
	structure.startCreate(null)
	structure.submitName('News')
	structure.requestClose()
	assert.equal(get(structure).confirm, 'discard')
	assert.equal(closes(), 1)
	structure.keepEditing()
	assert.equal(get(structure).confirm, null)
	structure.requestClose()
	structure.discard()
	assert.equal(closes(), 2)
})

test('Save sends the draft; a draft that deletes Topics asks first', () => {
	const { structure, saved } = dialog()
	structure.requestSave()
	assert.equal(saved.length, 0, 'nothing to save yet')
	structure.startRename('tech')
	structure.submitName('Technology')
	structure.requestSave()
	assert.deepEqual(saved.at(-1)?.topics, [
		{ id: 'tech', parentId: null, name: 'Technology' },
	])
	structure.remove('tech')
	structure.requestSave()
	assert.equal(get(structure).confirm, 'delete')
	assert.equal(saved.length, 1)
	structure.confirmSave()
	assert.deepEqual(saved.at(-1), {
		topics: [],
		subscriptions: [{ rssLink: 'a', topicId: null }],
		deletedTopicIds: ['tech'],
		revision: tree.revision,
	})
})

test('a new Topic in a collapsed Topic opens it and becomes selected', () => {
	const { structure } = dialog()
	structure.toggle('tech')
	structure.startCreate('tech')
	assert.equal(get(structure).collapsed.has('tech'), false)
	structure.submitName('Code')
	assert.equal(get(structure).selected, 'new-1')
})

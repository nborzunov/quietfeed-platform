import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import type { TopicTree } from '../api.ts'
import { createTopicState } from './state.ts'

const tree = (topics: TopicTree['topics'] = []): TopicTree => ({
	revision: 'fixture',
	topics,
	subscriptions: [{ rssLink: 'a', topicId: null, position: 0 }],
})

function memoryStorage() {
	const saved = new Map<string, string>()
	return {
		saved,
		getItem: (key: string) => saved.get(key) ?? null,
		setItem: (key: string, value: string) => void saved.set(key, value),
	}
}

test('collapsed Topics are remembered in the browser per account', () => {
	const storage = memoryStorage()
	const topics = createTopicState({ storage: () => storage })
	topics.open('u1')
	topics.toggle('tech')
	assert.deepEqual([...get(topics).collapsed], ['tech'])
	const again = createTopicState({ storage: () => storage })
	again.open('u1')
	assert.deepEqual([...get(again).collapsed], ['tech'])
	again.toggle('tech')
	assert.deepEqual([...get(again).collapsed], [])
	const other = createTopicState({ storage: () => storage })
	other.open('u2')
	assert.deepEqual([...get(other).collapsed], [])
})

test('New Topic from a Subscription creates the Topic in place and moves the Subscription into it', async () => {
	const calls: string[] = []
	const created = tree([
		{ id: 't1', parentId: null, name: 'Tech', position: 0 },
	])
	const topics = createTopicState({
		storage: memoryStorage,
		createTopic: async (input) => {
			calls.push(
				`create ${input.name} in ${input.parentId} for ${input.rssLink}`,
			)
			return {
				...created,
				subscriptions: [{ rssLink: 'a', topicId: 't1', position: 0 }],
			}
		},
	})
	topics.load(tree())
	topics.startCreate(null, 'a')
	await topics.submitName('  Tech ')
	assert.deepEqual(calls, ['create Tech in null for a'])
	assert.equal(get(topics).editing, null)
	assert.equal(get(topics).tree.subscriptions[0].topicId, 't1')
})

test('an empty or unchanged name cancels the edit without a request', async () => {
	let requests = 0
	const topics = createTopicState({
		storage: memoryStorage,
		renameTopic: async () => {
			requests++
			return tree()
		},
		createTopic: async () => {
			requests++
			return tree()
		},
	})
	topics.load(tree([{ id: 't1', parentId: null, name: 'Tech', position: 0 }]))
	topics.startRename('t1')
	await topics.submitName('Tech')
	topics.startCreate(null)
	await topics.submitName('   ')
	assert.equal(requests, 0)
	assert.equal(get(topics).editing, null)
})

test('Delete asks first, then deletes; a failure keeps the tree and says why', async () => {
	const deleted: string[] = []
	const topics = createTopicState({
		storage: memoryStorage,
		deleteTopic: async (topicId) => {
			deleted.push(topicId)
			throw new Error('offline')
		},
	})
	const start = tree([{ id: 't1', parentId: null, name: 'Tech', position: 0 }])
	topics.load(start)
	topics.requestDelete('t1')
	assert.equal(get(topics).deleting?.name, 'Tech')
	assert.deepEqual(deleted, [])
	await topics.confirmDelete()
	assert.deepEqual(deleted, ['t1'])
	assert.equal(get(topics).deleting, null)
	assert.equal(get(topics).tree, start)
	assert.notEqual(get(topics).message, '')
})

test('the structure dialog closes once its Save is taken and reports the new tree', async () => {
	const changed: TopicTree[] = []
	const saved = tree([{ id: 't9', parentId: null, name: 'News', position: 0 }])
	const topics = createTopicState({
		storage: memoryStorage,
		saveStructure: async () => saved,
		onChanged: (next) => changed.push(next),
	})
	topics.openStructure('t1')
	assert.deepEqual(get(topics).structure, { open: true, focusTopicId: 't1' })
	assert.equal(
		await topics.saveStructure({
			revision: saved.revision,
			topics: [],
			subscriptions: [],
			deletedTopicIds: [],
		}),
		true,
	)
	assert.equal(get(topics).structure.open, false)
	assert.deepEqual(changed, [saved])
})

test('a failed new name keeps the field for another try, which saves', async () => {
	let attempts = 0
	const topics = createTopicState({
		storage: memoryStorage,
		createTopic: async (input) => {
			attempts++
			if (attempts === 1) throw new Error('offline')
			return tree([{ id: 't1', parentId: null, name: input.name, position: 0 }])
		},
	})
	topics.load(tree())
	topics.startCreate(null)
	await topics.submitName('Tech')
	assert.deepEqual(get(topics).editing, { mode: 'create', parentId: null })
	assert.notEqual(get(topics).message, '')
	await topics.submitName('Tech')
	assert.equal(get(topics).editing, null)
	assert.equal(get(topics).tree.topics[0]?.name, 'Tech')
})

test('switching accounts drops open Topic operations and ignores old responses', async () => {
	const changed: TopicTree[] = []
	const first = tree([{ id: 't1', parentId: null, name: 'First', position: 0 }])
	const second = tree([
		{ id: 't2', parentId: null, name: 'Second', position: 0 },
	])
	const response = Promise.withResolvers<TopicTree>()
	const topics = createTopicState({
		storage: memoryStorage,
		renameTopic: () => response.promise,
		onChanged: (next) => changed.push(next),
	})
	topics.open('u1')
	topics.load(first)
	topics.startRename('t1')
	const saving = topics.submitName('Renamed')
	topics.openStructure()
	topics.open('u2')
	topics.load(second)
	response.resolve(first)
	await saving
	assert.equal(get(topics).tree, second)
	assert.equal(get(topics).editing, null)
	assert.equal(get(topics).structure.open, false)
	assert.equal(get(topics).saving, false)
	assert.deepEqual(changed, [])
})

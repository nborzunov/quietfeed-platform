import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TopicTree } from '../api.ts'
import {
	addTopic,
	changeCount,
	createDraft,
	deletedNames,
	draftMoveTargets,
	deleteTopic,
	draftRows,
	moveItem,
	renameTopic,
	restoreTopic,
	toStructure,
	type DraftRow,
} from './draft.ts'
import { dropDestination, dropZone } from './drop.ts'

/** Tech › Programming (rust), Tech (hacker), News, and cooking at the root. */
const tree: TopicTree = {
	revision: 'fixture',
	topics: [
		{ id: 'news', parentId: null, name: 'News', position: 1 },
		{ id: 'tech', parentId: null, name: 'Tech', position: 0 },
		{ id: 'code', parentId: 'tech', name: 'Programming', position: 0 },
	],
	subscriptions: [
		{ rssLink: 'rust', topicId: 'code', position: 0 },
		{ rssLink: 'hacker', topicId: 'tech', position: 0 },
		{ rssLink: 'cooking', topicId: null, position: 0 },
	],
}
const feeds = ['rust', 'hacker', 'cooking', 'added'].map((rssLink) => ({
	rssLink,
}))

const shape = (rows: DraftRow[]) =>
	rows.map(
		(row) =>
			`${'  '.repeat(row.depth)}${row.type === 'topic' ? row.name : row.rssLink}${row.tag ? ` [${row.tag}]` : ''}`,
	)

test('a draft starts as the saved structure, with new Subscriptions at the root', () => {
	const draft = createDraft(tree, feeds)
	assert.deepEqual(shape(draftRows(draft)), [
		'Tech',
		'  Programming',
		'    rust',
		'  hacker',
		'News',
		'cooking',
		'added',
	])
	assert.equal(changeCount(draft), 0)
})

test('create, rename and move are tagged and counted', () => {
	let draft = createDraft(tree, feeds)
	const created = addTopic(draft, null, 'Reading')
	draft = renameTopic(created.draft, 'news', 'World news')
	draft = moveItem(
		draft,
		{ type: 'subscription', rssLink: 'cooking' },
		{
			parentId: created.id,
		},
	)
	draft = moveItem(
		draft,
		{ type: 'topic', id: 'news' },
		{ parentId: null, index: 0 },
	)
	assert.deepEqual(shape(draftRows(draft)), [
		'World news [moved]',
		'Tech',
		'  Programming',
		'    rust',
		'  hacker',
		'Reading [new]',
		'  cooking [moved]',
		'added',
	])
	assert.equal(changeCount(draft), 3)
	assert.deepEqual(
		toStructure(draft).topics.map((topic) => topic.id),
		['news', 'tech', 'code', 'new-1'],
	)
})

test('a Topic never moves inside itself', () => {
	const draft = createDraft(tree, feeds)
	assert.equal(
		moveItem(draft, { type: 'topic', id: 'tech' }, { parentId: 'code' }),
		draft,
	)
})

test('deleting lifts what the Topic holds into its place; Restore puts it back', () => {
	const start = createDraft(tree, feeds)
	const deleted = deleteTopic(start, 'tech')
	assert.deepEqual(shape(draftRows(deleted)), [
		'Programming [moved]',
		'  rust',
		'News',
		'cooking',
		'added',
		'hacker [moved]',
	])
	assert.deepEqual(deletedNames(deleted), ['Tech'])
	assert.equal(changeCount(deleted), 3)
	assert.deepEqual(
		toStructure(deleted).topics.map((topic) => topic.id),
		['code', 'news'],
	)
	assert.deepEqual(toStructure(deleted).deletedTopicIds, ['tech'])
	const restored = restoreTopic(deleted, 'tech')
	assert.deepEqual(shape(draftRows(restored)), shape(draftRows(start)))
	assert.equal(changeCount(restored), 0)
})

test('a new Topic deleted in the draft just goes', () => {
	const created = addTopic(createDraft(tree, feeds), null, 'Temp')
	const draft = deleteTopic(created.draft, created.id)
	assert.deepEqual(deletedNames(draft), [])
	assert.equal(changeCount(draft), 0)
})

test('drop zones and destinations keep Topics above Subscriptions and out of themselves', () => {
	assert.equal(dropZone('topic', 1, 40), 'before')
	assert.equal(dropZone('topic', 20, 40), 'into')
	assert.equal(dropZone('subscription', 30, 40), 'after')
	const rows = draftRows(createDraft(tree, feeds))
	const row = (name: string) => {
		const found = rows.find((entry) =>
			entry.type === 'topic' ? entry.name === name : entry.rssLink === name,
		)!
		return found.type === 'topic'
			? {
					type: 'topic' as const,
					id: found.id,
					parentId: found.parentId,
					index: found.index,
				}
			: {
					type: 'subscription' as const,
					rssLink: found.rssLink,
					parentId: found.parentId,
					index: found.index,
				}
	}
	assert.deepEqual(dropDestination(tree, row('cooking'), row('Tech'), 'into'), {
		parentId: 'tech',
	})
	assert.equal(
		dropDestination(tree, row('Tech'), row('Programming'), 'into'),
		null,
	)
	assert.deepEqual(dropDestination(tree, row('Tech'), row('News'), 'after'), {
		parentId: null,
		index: 1,
	})
	assert.equal(dropDestination(tree, row('Tech'), row('News'), 'before'), null)
	assert.deepEqual(
		dropDestination(tree, row('hacker'), row('News'), 'before'),
		{ parentId: null, index: 0 },
	)
	assert.deepEqual(
		dropDestination(tree, row('Programming'), row('cooking'), 'after'),
		{ parentId: null },
	)
})

test('Move to… in the draft offers the root and the Topics outside the moved one', () => {
	const rows = draftRows(createDraft(tree, feeds))
	const tech = rows.find((row) => row.type === 'topic' && row.id === 'tech')!
	assert.deepEqual(
		draftMoveTargets(createDraft(tree, feeds), tech).map((target) => [
			target.parentId,
			target.current,
		]),
		[
			[null, true],
			['news', false],
		],
	)
})

test('Restore leaves a lifted Topic and Subscription in their new order after explicit moves', () => {
	let draft = deleteTopic(createDraft(tree, feeds), 'tech')
	draft = moveItem(
		draft,
		{ type: 'topic', id: 'code' },
		{ parentId: null, index: 1 },
	)
	draft = moveItem(
		draft,
		{ type: 'subscription', rssLink: 'hacker' },
		{ parentId: null, index: 0 },
	)
	draft = restoreTopic(draft, 'tech')
	assert.deepEqual(
		draftRows(draft)
			.filter((row) => row.depth === 0)
			.map((row) => (row.type === 'topic' ? row.name : row.rssLink)),
		['Tech', 'News', 'Programming', 'hacker', 'cooking', 'added'],
	)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import type { TopicDestination } from '../api.ts'
import { createTreeDrag } from './drag.ts'
import type { DropRow } from './drop.ts'

const topics = [
	{ id: 'tech', parentId: null, name: 'Tech', position: 0 },
	{ id: 'news', parentId: null, name: 'News', position: 1 },
]
const tech: DropRow = { type: 'topic', id: 'tech', parentId: null, index: 0 }
const news: DropRow = { type: 'topic', id: 'news', parentId: null, index: 1 }
const feed: DropRow = {
	type: 'subscription',
	rssLink: 'a',
	parentId: 'tech',
	index: 0,
}

function harness(ordered: boolean) {
	const moves: [string, TopicDestination][] = []
	const drag = createTreeDrag({
		tree: () => ({ topics }),
		ordered: () => ordered,
		onMove: (row, to) =>
			moves.push([row.type === 'topic' ? row.id : row.rssLink, to]),
	})
	return { drag, moves }
}

test('a drop into a Topic moves there; on the list it goes to the root', () => {
	const { drag, moves } = harness(true)
	assert.equal(drag.over(news, 'news', 20, 40), false, 'nothing dragged yet')
	drag.start(feed)
	drag.over(news, 'news', 20, 40)
	assert.deepEqual(get(drag).hover, { key: 'news', zone: 'into' })
	drag.drop(news)
	drag.start(feed)
	drag.overList()
	drag.drop(null)
	assert.deepEqual(moves, [
		['a', { parentId: 'news' }],
		['a', { parentId: null }],
	])
	assert.deepEqual(get(drag), { dragging: null, hover: null })
})

test('between rows sets the place only in the saved order', () => {
	const ordered = harness(true)
	ordered.drag.start(tech)
	ordered.drag.over(news, 'news', 39, 40)
	ordered.drag.drop(news)
	assert.deepEqual(ordered.moves, [['tech', { parentId: null, index: 1 }]])

	const sorted = harness(false)
	sorted.drag.start(feed)
	sorted.drag.over(news, 'news', 1, 40)
	assert.deepEqual(get(sorted.drag).hover?.zone, 'into')
	sorted.drag.drop(news)
	assert.deepEqual(sorted.moves, [['a', { parentId: 'news' }]])
})

test('a drop within the same level leaves the saved order alone under other sorts', () => {
	const { drag, moves } = harness(false)
	const first: DropRow = {
		type: 'subscription',
		rssLink: 'first',
		parentId: null,
		index: 0,
	}
	const second: DropRow = { ...first, rssLink: 'second', index: 1 }
	drag.start(first)
	drag.over(second, 'second', 30, 40)
	drag.drop(second)
	assert.deepEqual(moves, [])
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TimelineFeed, TopicTree } from '../api.ts'
import { ORGANIZED_SORT } from '../reader/filters.ts'
import {
	columnView,
	moveTargets,
	newTopicSlot,
	shownFeeds,
	topicContents,
	type ColumnInput,
	type ColumnRow,
} from './tree.ts'

const feed = (
	rssLink: string,
	feedTitle: string,
	unreadCount: number,
	latestPostAt: string,
	kind?: TimelineFeed['kind'],
): TimelineFeed => ({
	rssLink,
	feedTitle,
	unreadCount,
	latestPostAt,
	subscribedAt: '2026-01-01',
	postCount: 10,
	notify: false,
	notifyEmail: false,
	notifyPush: false,
	...(kind ? { kind } : {}),
})

/** Tech › Programming holds Rust; Tech holds Hacker; News is empty; Cooking is at the root. */
const tree: TopicTree = {
	revision: 'fixture',
	topics: [
		{ id: 'tech', parentId: null, name: 'Tech', position: 1 },
		{ id: 'news', parentId: null, name: 'News', position: 0 },
		{ id: 'code', parentId: 'tech', name: 'Programming', position: 0 },
	],
	subscriptions: [
		{ rssLink: 'rust', topicId: 'code', position: 0 },
		{ rssLink: 'hacker', topicId: 'tech', position: 0 },
		{ rssLink: 'cooking', topicId: null, position: 0 },
	],
}

const feeds = [
	feed('rust', 'Rust Blog', 3, '2026-03-01'),
	feed('hacker', 'Hacker News', 0, '2026-01-01'),
	feed('cooking', 'Cooking', 5, '2026-02-01', 'video'),
]

function rows(patch: Partial<ColumnInput> = {}, filters = {}) {
	return columnView({
		feeds,
		tree,
		kind: 'all',
		collapsed: new Set(),
		...patch,
		filters: {
			search: '',
			unread: false,
			sort: ORGANIZED_SORT,
			showTopics: true,
			...filters,
		},
	}).rows
}

/** Rows as "depth:name". */
const names = (list: ColumnRow[]) =>
	list.map(
		(row) =>
			`${row.depth}:${row.type === 'topic' ? row.topic.name : row.feed.feedTitle}`,
	)

test('the tree lists Topics above Subscriptions in each level, in the organized order', () => {
	assert.deepEqual(names(rows()), [
		'0:News',
		'0:Tech',
		'1:Programming',
		'2:Rust Blog',
		'1:Hacker News',
		'0:Cooking',
	])
})

test('a Topic shows the unread total of everything under it', () => {
	const tech = rows().find(
		(row) => row.type === 'topic' && row.topic.id === 'tech',
	)
	assert.equal(tech?.type === 'topic' && tech.unread, 3)
})

test('a collapsed Topic hides what is under it and keeps its totals', () => {
	const list = rows({ collapsed: new Set(['tech']) })
	assert.deepEqual(names(list), ['0:News', '0:Tech', '0:Cooking'])
	const tech = list[1]
	assert.ok(tech.type === 'topic' && !tech.expanded && tech.hasChildren)
	assert.equal(tech.type === 'topic' && tech.unread, 3)
})

test('each level sorts on its own and a Topic sorts by the values under it', () => {
	// Most unread: Tech (3) above News (0); Cooking (5) stays below the Topics.
	assert.deepEqual(names(rows({}, { sort: 'unread' })), [
		'0:Tech',
		'1:Programming',
		'2:Rust Blog',
		'1:Hacker News',
		'0:News',
		'0:Cooking',
	])
	assert.deepEqual(names(rows({}, { sort: 'alphabetical' })).slice(0, 2), [
		'0:News',
		'0:Tech',
	])
	// Newest posts: Tech's newest Post (March) is newer than empty News.
	assert.deepEqual(names(rows({}, { sort: 'publication' })).slice(0, 1), [
		'0:Tech',
	])
})

test('Unread only and the Kind tab hide what does not match and the Topics left empty', () => {
	assert.deepEqual(names(rows({}, { unread: true })), [
		'0:Tech',
		'1:Programming',
		'2:Rust Blog',
		'0:Cooking',
	])
	assert.deepEqual(names(rows({ kind: 'video' })), ['0:Cooking'])
})

test('a search shows its matches with their parent Topics, opened', () => {
	const list = rows(
		{ collapsed: new Set(['tech', 'code']) },
		{ search: 'rust' },
	)
	assert.deepEqual(names(list), ['0:Tech', '1:Programming', '2:Rust Blog'])
	assert.ok(list.every((row) => row.type !== 'topic' || row.expanded))
})

test('filtering descendants leaves the Topic unread total intact', () => {
	const tech = rows({}, { search: 'hacker' }).find(
		(row) => row.type === 'topic' && row.topic.id === 'tech',
	)
	assert.equal(tech?.type === 'topic' && tech.unread, 3)
})

test('the flat list shows every Subscription with its Topic path; Organized reads as Newest posts', () => {
	const list = rows({}, { showTopics: false })
	assert.deepEqual(names(list), ['0:Rust Blog', '0:Cooking', '0:Hacker News'])
	assert.deepEqual(
		list.map((row) => row.type === 'subscription' && row.path),
		[['Tech', 'Programming'], [], ['Tech']],
	)
})

test('a Subscription the tree does not know yet sits at the end of the root', () => {
	const list = rows({
		feeds: [...feeds, feed('new', 'Aardvark', 0, '2026-04-01')],
	})
	assert.deepEqual(names(list).slice(-2), ['0:Cooking', '0:Aardvark'])
	assert.deepEqual(
		shownFeeds(list).map((item) => item.rssLink),
		['rust', 'hacker', 'cooking', 'new'],
	)
})

test('Move to… offers the root first and never a Topic inside the moved one', () => {
	assert.deepEqual(
		moveTargets(tree, { type: 'topic', id: 'tech' }).map((target) => [
			target.parentId,
			target.depth,
			target.current,
		]),
		[
			[null, 0, true],
			['news', 0, false],
		],
	)
	assert.deepEqual(
		moveTargets(tree, { type: 'subscription', rssLink: 'rust' }).map(
			(target) => [target.parentId, target.current],
		),
		[
			[null, false],
			['news', false],
			['tech', false],
			['code', true],
		],
	)
	assert.deepEqual(topicContents(tree, 'tech'), { topics: 1, subscriptions: 1 })
})

test('a New Topic field goes first at the root or right after its parent', () => {
	const ids = ['tech', null, 'news']
	assert.equal(newTopicSlot(ids, null), null)
	assert.equal(newTopicSlot(ids, { mode: 'rename' }), null)
	assert.equal(newTopicSlot(ids, { mode: 'create', parentId: null }), -1)
	assert.equal(newTopicSlot(ids, { mode: 'create', parentId: 'news' }), 2)
})

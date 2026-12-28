import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import { messages as m } from '../i18n/en.ts'
import {
	createFilters,
	filterSources,
	ORGANIZED_SORT,
	showTopicsChange,
	sortOptions,
} from './filters.ts'

test('explicit sort choices cover both directions and persist one selected order', () => {
	const saved = new Map<string, string>()
	const storage = {
		getItem: (key: string) => saved.get(key) ?? null,
		setItem: (key: string, value: string) => {
			saved.set(key, value)
		},
	}
	const filters = createFilters(storage)
	filters.open('reader', 'sources')
	const sources = [
		{
			rssLink: 'a',
			feedTitle: 'Alpha',
			postCount: 1,
			unreadCount: 1,
			notify: false,
			notifyEmail: false,
			notifyPush: false,
			latestPostAt: '2026-01-01',
			subscribedAt: '2026-01-01',
		},
		{
			rssLink: 'b',
			feedTitle: 'Beta',
			postCount: 2,
			unreadCount: 2,
			notify: false,
			notifyEmail: false,
			notifyPush: false,
			latestPostAt: '2026-02-01',
			subscribedAt: '2026-02-01',
		},
	]
	for (const [first, second] of [
		['publication', 'publication-asc'],
		['alphabetical', 'alphabetical-desc'],
		['unread', 'unread-asc'],
		['subscribed', 'subscribed-asc'],
	]) {
		filters.set({ sort: first })
		const normal = filterSources(sources, get(filters)).map((x) => x.rssLink)
		filters.set({ sort: second })
		assert.deepEqual(
			filterSources(sources, get(filters)).map((x) => x.rssLink),
			normal.toReversed(),
		)
	}
	const reopened = createFilters(storage)
	reopened.open('reader', 'sources')
	assert.equal(get(reopened).sort, 'subscribed-asc')
	assert.equal(
		'reverse' in JSON.parse(saved.get('reader:reader:sources')!),
		false,
	)
	assert.equal(sortOptions('sources').length, 9)
	assert.deepEqual(
		sortOptions('posts').map((x) => x.label),
		[m.newestPosts, m.oldestPosts],
	)
})

test('legacy reverse preferences become equivalent explicit choices', () => {
	for (const [sort, expected] of [
		['publication', 'publication-asc'],
		['alphabetical', 'alphabetical-desc'],
		['unread', 'unread-asc'],
		['subscribed', 'subscribed-asc'],
		['favorite', 'favorite-asc'],
		['oldest', 'newest'],
		['newest', 'oldest'],
	]) {
		const filters = createFilters({
			getItem: () => JSON.stringify({ sort, reverse: true }),
			setItem: () => {},
		})
		filters.open('reader', 'sources')
		assert.equal(get(filters).sort, expected)
	}
})

test('opening a view from an unread link turns the Unread filter on and keeps it', () => {
	const saved = new Map<string, string>()
	const storage = {
		getItem: (key: string) => saved.get(key) ?? null,
		setItem: (key: string, value: string) => {
			saved.set(key, value)
		},
	}
	const filters = createFilters(storage)
	filters.open('reader', 'https://example.com/feed')
	assert.equal(get(filters).unread, false)
	filters.open('reader', 'https://example.com/feed', { unread: true })
	assert.equal(get(filters).unread, true)

	const other = createFilters(storage)
	other.open('reader', 'https://example.com/other', { unread: true })
	assert.equal(get(other).unread, true)
	const reopened = createFilters(storage)
	reopened.open('reader', 'https://example.com/other')
	assert.equal(get(reopened).unread, true)
})

test('"Organized list" comes first and is disabled in the flat list', () => {
	const [organized] = sortOptions('sources')
	assert.equal(organized.value, ORGANIZED_SORT)
	assert.equal(organized.disabled, undefined)
	const [flat] = sortOptions('sources', '', { showTopics: false })
	assert.equal(flat.disabled, true)
	assert.equal(flat.description, m.topics.organizedNeedsTopics)
})

test('turning Show Topics off leaves "Organized list" for Newest posts; on again keeps the sort', () => {
	assert.deepEqual(showTopicsChange({ sort: ORGANIZED_SORT }, false), {
		showTopics: false,
		sort: 'publication',
	})
	assert.deepEqual(showTopicsChange({ sort: 'unread' }, false), {
		showTopics: false,
	})
	assert.deepEqual(showTopicsChange({ sort: 'publication' }, true), {
		showTopics: true,
	})
})

test('Show Topics is on by default and remembered in the browser', () => {
	const saved = new Map<string, string>()
	const storage = {
		getItem: (key: string) => saved.get(key) ?? null,
		setItem: (key: string, value: string) => void saved.set(key, value),
	}
	const filters = createFilters(storage)
	filters.open('reader', 'sources')
	assert.equal(get(filters).showTopics, true)
	filters.set({ showTopics: false })
	const again = createFilters(storage)
	again.open('reader', 'sources')
	assert.equal(get(again).showTopics, false)
})

test('Later keeps its Length and Progress filters; a value it no longer knows is dropped', () => {
	const saved = new Map<string, string>()
	const storage = {
		getItem: (key: string) => saved.get(key) ?? null,
		setItem: (key: string, value: string) => {
			saved.set(key, value)
		},
	}
	const filters = createFilters(storage)
	filters.open('reader', 'later')
	filters.set({ length: 'medium', progress: 'not-started' })
	const reopened = createFilters(storage)
	reopened.open('reader', 'later')
	assert.equal(get(reopened).length, 'medium')
	assert.equal(get(reopened).progress, 'not-started')
	saved.set('reader:reader:later', JSON.stringify({ length: 'epic' }))
	const old = createFilters(storage)
	old.open('reader', 'later')
	assert.equal(get(old).length, undefined)
})

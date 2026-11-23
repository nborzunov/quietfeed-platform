import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import {
	createFilters,
	filterPosts,
	filterSources,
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
	const posts = sources.map((x) => ({
		...x,
		postId: x.rssLink,
		link: x.rssLink,
		pubDate: x.latestPostAt,
		content: '',
		contentSnippet: '',
		read: false,
		favoriteAt: x.latestPostAt,
		laterAt: x.latestPostAt,
	}))
	for (const [first, second] of [
		['publication', 'publication-asc'],
		['favorite', 'favorite-asc'],
		['oldest', 'newest'],
	]) {
		filters.set({ sort: first })
		const normal = filterPosts(posts, get(filters), 'later').map(
			(x) => x.postId,
		)
		filters.set({ sort: second })
		assert.deepEqual(
			filterPosts(posts, get(filters), 'later').map((x) => x.postId),
			normal.toReversed(),
		)
	}
	assert.equal(sortOptions('sources').length, 8)
	assert.deepEqual(
		sortOptions('posts').map((x) => x.label),
		['Newest posts', 'Oldest posts'],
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

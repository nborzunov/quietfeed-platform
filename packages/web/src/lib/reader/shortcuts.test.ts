import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PostSummary, TimelineFeed } from '../api.ts'
import { routeKey } from './href.ts'
import {
	readerShortcuts,
	refreshAvailableAt,
	type ReaderShortcutView,
} from './shortcuts.ts'

const post = (postId: string, link = `https://example.com/${postId}`) =>
	({
		postId,
		rssLink: 'https://a.example/feed',
		link,
		read: false,
	}) as PostSummary
const feed = (rssLink: string, kind?: TimelineFeed['kind']) =>
	({ rssLink, kind, postCount: 1, unreadCount: 0 }) as TimelineFeed

function setup(patch: Partial<ReaderShortcutView> = {}) {
	const calls: string[] = []
	let current: ReaderShortcutView = {
		kind: 'all',
		source: 'https://a.example/feed',
		post: '',
		items: [post('one'), post('two'), post('three')],
		feeds: [
			feed('https://a.example/feed', 'posts'),
			feed('https://b.example/feed', 'video'),
			feed('https://c.example/feed', 'posts'),
		],
		openFeed: feed('https://a.example/feed', 'posts'),
		openPost: null,
		focusPostId: '',
		focusIsNext: false,
		hasMore: false,
		canMarkAll: true,
		canUndo: false,
		busy: false,
		refreshing: false,
		now: 1_000_000,
		...patch,
	}
	const handlers = readerShortcuts(() => current, {
		navigate: (href) => calls.push(`go ${href}`),
		toggleRead: (id) => calls.push(`read ${id}`),
		toggleCollection: (id, collection) => calls.push(`${collection} ${id}`),
		refresh: () => calls.push('refresh'),
		addSource: () => calls.push('add'),
		selectKind: (kind) => calls.push(`kind ${kind}`),
		focusSearch: () => calls.push('search'),
		openOriginal: (url) => calls.push(`open ${url}`),
		copyLink: (url) => calls.push(`copy ${url}`),
		markAllRead: () => calls.push('mark all'),
		undo: () => calls.push('undo'),
		loadMore: () => calls.push('more'),
	})
	return {
		calls,
		run: (id: keyof typeof handlers) => handlers[id]?.(),
		set: (next: Partial<ReaderShortcutView>) => {
			current = { ...current, ...next }
		},
	}
}

const a = routeKey('https://a.example/feed')
const c = routeKey('https://c.example/feed')

test('j opens the first Post, then the next; k the previous; none past the ends', () => {
	const { calls, run, set } = setup()
	run('post.next')
	set({ post: 'one' })
	run('post.next')
	run('post.previous')
	set({ post: 'three' })
	run('post.next')
	assert.deepEqual(calls, [
		`go /?source=${a}&post=one`,
		`go /?source=${a}&post=two`,
	])
})

test('j and k work in New posts, and j past the last loaded Post loads the next page', () => {
	const { calls, run, set } = setup({
		source: '',
		post: 'three',
		hasMore: true,
	})
	run('post.next')
	run('post.previous')
	assert.deepEqual(calls, ['more', 'go /?post=two'])
})

test('n and p move through the Subscriptions of the open Kind tab', () => {
	const { calls, run, set } = setup({ kind: 'posts' })
	run('subscription.next')
	run('subscription.previous')
	set({ source: '' })
	run('subscription.previous')
	set({ source: 'favorite' })
	run('subscription.next')
	assert.deepEqual(calls, [
		`go /?kind=posts&source=${c}`,
		`go /?kind=posts&source=${c}`,
		`go /?kind=posts&source=${a}`,
	])
})

test('Post actions need an open Post and an idle reader', () => {
	const { calls, run, set } = setup()
	run('post.toggleRead')
	run('post.favorite')
	set({ post: 'two', openPost: post('two') })
	run('post.toggleRead')
	run('post.favorite')
	run('post.later')
	run('post.openOriginal')
	run('post.copyLink')
	set({ busy: true })
	run('post.toggleRead')
	assert.deepEqual(calls, [
		'read two',
		'favorite two',
		'later two',
		'open https://example.com/two',
		'copy https://example.com/two',
	])
})

test('Escape closes the open Post back to its list', () => {
	const { calls, run, set } = setup()
	run('post.close')
	set({ post: 'two', openPost: post('two') })
	run('post.close')
	assert.equal(calls.length, 1)
	assert.match(calls[0], /^go \/\?source=r_[a-z0-9]+$/)
})

test('refresh waits out the cooldown and a running refresh', () => {
	const now = 1_000_000
	const cooling = {
		...feed('https://a.example/feed'),
		refresh: { manualAt: now - 60_000 },
	}
	assert.equal(refreshAvailableAt(cooling), now + 240_000)
	const { calls, run, set } = setup({ openFeed: cooling, now })
	run('subscription.refresh')
	set({ now: now + 240_001 })
	run('subscription.refresh')
	set({ refreshing: true })
	run('subscription.refresh')
	set({ refreshing: false, openFeed: null })
	run('subscription.refresh')
	assert.deepEqual(calls, ['refresh'])
})

test('Kind tabs, search and Add pass straight through', () => {
	const { calls, run } = setup()
	run('kind.video')
	run('kind.all')
	run('search.focus')
	run('source.add')
	assert.deepEqual(calls, ['kind video', 'kind all', 'search', 'add'])
})

test('Shift+A marks all as read while the list allows it; u undoes it while the toast shows', () => {
	const { calls, run, set } = setup()
	run('list.markAllRead')
	set({ canMarkAll: false })
	run('list.markAllRead')
	set({ canMarkAll: true, post: 'two', openPost: post('two') })
	run('list.markAllRead')
	run('list.undo')
	set({ canUndo: true })
	run('list.undo')
	assert.deepEqual(calls, ['mark all', 'undo'])
})

test('after a Post leaves New posts, j opens the selected next Post and k the one before it', () => {
	const { calls, run } = setup({
		source: '',
		post: '',
		focusPostId: 'two',
		focusIsNext: true,
	})
	run('post.next')
	run('post.previous')
	assert.deepEqual(calls, ['go /?post=two', 'go /?post=one'])
})

test('after leaving a Post that stays listed, j and k step from it', () => {
	const { calls, run } = setup({ post: '', focusPostId: 'two' })
	run('post.next')
	run('post.previous')
	assert.deepEqual(calls, [
		`go /?source=${a}&post=three`,
		`go /?source=${a}&post=one`,
	])
})

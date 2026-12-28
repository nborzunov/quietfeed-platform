import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PostSummary } from '../api.ts'
import { searchShortcuts } from './shortcuts.ts'

const post = (postId: string) =>
	({ postId, link: `https://a.example/${postId}` }) as PostSummary

function setup(open: string, focused = '') {
	const calls: string[] = []
	const items = [post('a'), post('b')]
	const keys = searchShortcuts(
		() => ({
			post: open,
			focusPostId: focused,
			items,
			openPost: items.find((item) => item.postId === open) ?? null,
			hasMore: true,
			busy: false,
		}),
		{
			openPost: (id) => calls.push(`open ${id}`),
			closePost: () => calls.push('close'),
			loadMore: () => calls.push('more'),
			toggleRead: (id) => calls.push(`read ${id}`),
			toggleCollection: (id, list) => calls.push(`${list} ${id}`),
			openOriginal: (url) => calls.push(url),
			copyLink: (url) => calls.push(`copy ${url}`),
		},
	)
	return { calls, keys }
}

test('next and previous walk the results, then ask for the next page', () => {
	const none = setup('')
	none.keys['post.next']!()
	const first = setup('a')
	first.keys['post.next']!()
	first.keys['post.previous']!()
	const last = setup('', 'b')
	last.keys['post.next']!()
	assert.deepEqual(
		[none.calls, first.calls, last.calls],
		[['open a'], ['open b'], ['more']],
	)
})

test('the open Post answers to its keys; without one they do nothing', () => {
	const ids = [
		'post.toggleRead',
		'post.favorite',
		'post.later',
		'post.openOriginal',
		'post.copyLink',
	] as const
	const open = setup('a')
	for (const id of ids) open.keys[id]!()
	assert.deepEqual(open.calls, [
		'read a',
		'favorite a',
		'later a',
		'https://a.example/a',
		'copy https://a.example/a',
	])
	const closed = setup('')
	for (const id of ids) closed.keys[id]!()
	assert.deepEqual(closed.calls, [])
})

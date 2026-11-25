import assert from 'node:assert/strict'
import { test } from 'node:test'
import { listHasArtwork, sourceArtworkUrl } from './media.ts'

const post = (
	over: Partial<{ imageUrl: string; link: string; content: string }> = {},
) => ({
	link: 'https://example.com/a',
	content: '<p>Text only</p>',
	...over,
})

test('a list without any artwork drops the lane', () => {
	assert.equal(listHasArtwork([post(), post()]), false)
	assert.equal(listHasArtwork([]), false)
})

test('one Post with artwork keeps the lane for the whole list', () => {
	assert.equal(
		listHasArtwork([post(), post({ imageUrl: 'https://example.com/a.jpg' })]),
		true,
	)
	assert.equal(
		listHasArtwork([
			post({ content: '<img src="https://example.com/b.png">' }),
		]),
		true,
	)
	assert.equal(
		listHasArtwork([
			post({ link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }),
		]),
		true,
	)
})

test('podcast artwork keeps the lane even when Posts have none', () => {
	assert.equal(listHasArtwork([post()], 'https://example.com/show.jpg'), true)
	assert.equal(listHasArtwork([post()], 'not a url'), false)
})

test('Source artwork ignores insecure links and YouTube stand-ins', () => {
	assert.equal(sourceArtworkUrl(undefined, 'posts'), null)
	assert.equal(sourceArtworkUrl('http://example.com/a.png', 'posts'), null)
	assert.equal(
		sourceArtworkUrl('https://www.youtube.com/favicon.ico', 'video'),
		null,
	)
	assert.equal(
		sourceArtworkUrl('https://i.ytimg.com/vi/abc/hqdefault.jpg', 'video'),
		null,
	)
	assert.equal(
		sourceArtworkUrl('https://example.com/a.png', 'posts'),
		'https://example.com/a.png',
	)
})

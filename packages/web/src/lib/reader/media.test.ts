import assert from 'node:assert/strict'
import { test } from 'node:test'
import { listHasArtwork, postMedia, sourceArtworkUrl } from './media.ts'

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

test('a Post opens with the player of its provider', () => {
	const cases = [
		['https://vimeo.com/76979871', 'vimeo', '76979871'],
		['https://vimeo.com/channels/staffpicks', null, ''],
		['https://vimeo.com/beeple', null, ''],
		[
			'https://m.soundcloud.com/flume/all-of-the-worlds?utm_source=x',
			'soundcloud',
			'https://soundcloud.com/flume/all-of-the-worlds',
		],
		['https://soundcloud.com/flume', null, ''],
		['https://soundcloud.com/flume/sets', null, ''],
		['https://soundcloud.com/flume/sets/skin', null, ''],
		['https://notvimeo.com/76979871', null, ''],
		['https://www.twitch.tv/videos/2960555530', 'twitch', '2960555530'],
		['https://m.twitch.tv/videos/2960555530?t=1h', 'twitch', '2960555530'],
		['https://www.twitch.tv/twitch', null, ''],
		['https://www.twitch.tv/twitch/videos', null, ''],
	] as const
	for (const [link, provider, id] of cases)
		assert.deepEqual(
			postMedia({ link, postId: 'p' }),
			provider && { provider, id },
			link,
		)
})

test('a Bandcamp Post plays wherever its page is', () => {
	const link = 'https://shop.example.com/album/new-moon-remixes'
	assert.deepEqual(
		postMedia({ link, postId: 'bandcamp:ghostly/album/3345549482' }),
		{
			provider: 'bandcamp',
			id: 'album=3345549482',
		},
	)
	assert.deepEqual(
		postMedia({ link, postId: 'bandcamp:c418/track/7' })?.id,
		'track=7',
	)
	for (const id of [
		'bandcamp:c418/album/x',
		'bandcamp:c418/album/1/size=huge',
		'a',
	])
		assert.equal(postMedia({ link, postId: id }), null)
})

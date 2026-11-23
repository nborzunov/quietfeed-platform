import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readerHref, routeKey, resolveRouteKey } from './href.ts'

test('long URL identifiers become short stable links and resolve without local storage', () => {
	const source = 'https://herman.bearblog.dev/feed'
	const post = 'https://herman.bearblog.dev/the-upvote-dilemma/'
	const href = readerHref({ kind: 'all', source, post })
	assert.ok(href.length < 65)
	assert.ok(!href.includes('https'))
	const params = new URL(href, 'https://reader.example').searchParams
	assert.equal(resolveRouteKey(params.get('source')!, [source]), source)
	assert.equal(resolveRouteKey(params.get('post')!, [post]), post)
	assert.equal(routeKey(source), routeKey(source))
	assert.notEqual(routeKey(source), routeKey(source + '/'))
	assert.equal(resolveRouteKey('r_missing', [source]), null)
	assert.equal(resolveRouteKey(source, []), source)
	assert.equal(
		readerHref({ kind: 'all', source: 'favorite', post: 'saved' }),
		'/?source=favorite&post=saved',
	)
})

test('unread adds the unread filter deep link', () => {
	assert.equal(
		readerHref({ kind: 'all', source: 'favorite', unread: true }),
		'/?source=favorite&unread=1',
	)
	assert.equal(readerHref({ kind: 'all', unread: false }), '/')
})

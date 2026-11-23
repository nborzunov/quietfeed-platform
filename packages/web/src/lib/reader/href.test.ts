import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
	readerHref,
	resolveRouteKey,
	routeKey,
	UNREAD_PARAM,
	unreadFromParam,
} from './href.ts'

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

test('a link can open a Source with the Unread filter on', () => {
	const href = readerHref({
		kind: 'all',
		source: 'https://example.com/feed',
		unread: true,
	})
	const params = new URL(href, 'https://reader.example').searchParams
	assert.equal(unreadFromParam(params.get(UNREAD_PARAM)), true)
	assert.equal(unreadFromParam(null), false)
	assert.equal(unreadFromParam('0'), false)
	assert.ok(!readerHref({ kind: 'all', source: 'x' }).includes(UNREAD_PARAM))
	assert.equal(
		readerHref({ kind: 'all', source: 'favorite', unread: true }),
		'/?source=favorite&unread=1',
	)
	assert.equal(readerHref({ kind: 'all', unread: false }), '/')
})

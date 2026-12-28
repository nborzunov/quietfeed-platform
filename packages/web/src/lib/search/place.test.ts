import assert from 'node:assert/strict'
import { test } from 'node:test'
import { routeKey } from '../reader/href.ts'
import { searchHref, searchPlace, type SearchPlace } from './place.ts'

const SOURCE = 'https://a.example/feed'
const at = (href: string) => searchPlace(new URL(href, 'https://app.test'))

test('a search and its filters survive the address', () => {
	const place: SearchPlace = {
		q: '"solid state" -car ',
		kind: 'video',
		source: SOURCE,
		sort: 'oldest',
		post: 'https://a.example/post?id=1&x=2',
	}
	const href = searchHref(place)
	assert.ok(href.startsWith('/search?q='))
	// Sources use the reader's compact key.
	assert.deepEqual(at(href), { ...place, source: routeKey(SOURCE) })
})

test('defaults stay out of the address', () => {
	assert.equal(searchHref({}), '/search')
	assert.equal(
		searchHref({ q: '  ', kind: 'all', source: '', sort: 'best', post: '' }),
		'/search',
	)
	assert.equal(searchHref({ q: 'battery' }), '/search?q=battery')
})

test('an unknown Kind or sort falls back to All and Best match', () => {
	const place = at('/search?q=a&kind=books&sort=random')
	assert.equal(place.kind, 'all')
	assert.equal(place.sort, 'best')
	assert.deepEqual(at('/search'), {
		q: '',
		kind: 'all',
		source: '',
		sort: 'best',
		post: '',
	})
})

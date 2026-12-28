import assert from 'node:assert/strict'
import { test } from 'node:test'
import { messages as m } from '../i18n/en.ts'
import { NEW_POSTS } from '../reader/post-list.ts'
import { carryOver, noTitlesCopy } from './copy.ts'

const account = { searchEnabled: true, searchText: true }

test('a filter with words leads to global search, unless search is off', () => {
	assert.deepEqual(carryOver(' solid state ', account), {
		words: 'solid state',
		href: '/search?q=solid+state',
		searchText: true,
	})
	assert.equal(carryOver('  ', account), null)
	assert.equal(carryOver('battery', { ...account, searchEnabled: false }), null)
	assert.equal(carryOver('battery', null), null)
})

test('a filter without matches says where the Post may be', () => {
	const { search } = m
	assert.deepEqual(noTitlesCopy(NEW_POSTS, { searchText: true }), {
		title: search.noTitlesInNewPosts,
		description: search.maybeReadOrText,
	})
	assert.deepEqual(noTitlesCopy('favorite', { searchText: true }), {
		title: search.noTitles,
		description: search.maybeTextOrElsewhere,
	})
	assert.deepEqual(noTitlesCopy(NEW_POSTS, { searchText: false }), {
		title: search.noTitlesInNewPosts,
		description: search.maybeRead,
	})
	assert.deepEqual(noTitlesCopy('favorite', { searchText: false }), {
		title: search.noTitles,
		description: search.maybeElsewhere,
	})
})

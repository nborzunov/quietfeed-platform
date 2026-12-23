import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanLink, looksLikeLink } from './link.ts'

const link = 'https://example.com/feed.xml'

test('what a copy brings along is taken off a link', () => {
	for (const copied of [
		link,
		`  ${link}\n`,
		`${link}.`,
		`${link}...`,
		`${link},`,
		`(${link})`,
		`(see ${link}).`,
		`<${link}>`,
		`“${link}”`,
		`Follow this: ${link}, it is great`,
	])
		assert.equal(cleanLink(copied), link, copied)
})

test('punctuation that belongs to a link stays', () => {
	for (const kept of [
		'https://en.wikipedia.org/wiki/Mercury_(planet)',
		'https://example.com/',
		'https://example.com/a.b?c=d.e#f',
		'https://www.youtube.com/@some.channel',
	])
		assert.equal(cleanLink(kept), kept)
})

test('text without a link is only trimmed', () => {
	assert.equal(cleanLink('  example.com/feed. '), 'example.com/feed.')
	assert.equal(cleanLink('   '), '')
})

test('only a whole public link is worth checking unasked', () => {
	for (const yes of [link, 'http://example.com'])
		assert.equal(looksLikeLink(yes), true, yes)
	for (const no of ['', 'https://', 'https://exam', 'example.com', 'hello'])
		assert.equal(looksLikeLink(no), false, no)
})

test('a link with a space in it is kept whole', () => {
	const search = 'https://news.example/rss/search?q=climate change'
	assert.equal(cleanLink(search), search)
	assert.equal(cleanLink(` ${search}. `), search)
})

test('a quote or angle bracket after a link is taken off', () => {
	for (const copied of [`${link}"`, `${link}”.`, `${link}»`, `${link}>`])
		assert.equal(cleanLink(copied), link, copied)
})

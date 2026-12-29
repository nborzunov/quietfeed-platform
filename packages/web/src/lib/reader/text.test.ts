import assert from 'node:assert/strict'
import { test } from 'node:test'
import { messages as m } from '../i18n/en.ts'
import { plainSnippet, postLength, postSnippet } from './text.ts'

test('a snippet loses its HTML tags but none of its words', () => {
	assert.equal(
		plainSnippet('<p>One <a href="https://a.example">two</a><br/>three</p>'),
		'One two three',
	)
	assert.equal(
		plainSnippet('I <3 this update, it is > the last one'),
		'I <3 this update, it is > the last one',
	)
	assert.equal(plainSnippet('<two>'), '<two>')
	assert.equal(plainSnippet('a < b and c > d'), 'a < b and c > d')
	assert.equal(plainSnippet('One<!-- hidden --> two'), 'One two')
})

test('a short social Post keeps everything its author typed', () => {
	const contentSnippet =
		'run login <your-name> and cp <path> <output>  and std::vector<std::string>'
	assert.equal(
		postSnippet({ contentSnippet, short: true }),
		'run login <your-name> and cp <path> <output> and std::vector<std::string>',
	)
	assert.equal(postSnippet({ contentSnippet: '<p>One</p>' }), 'One')
})

test('only real declarations go, and CDATA keeps its words', () => {
	assert.equal(plainSnippet('if a <!b and c > d'), 'if a <!b and c > d')
	assert.equal(plainSnippet('<![CDATA[Hello <b>world</b>]]>'), 'Hello world')
})

test('brackets that close no CDATA stay', () => {
	assert.equal(plainSnippet('if (a[b[0]]>5) return'), 'if (a[b[0]]>5) return')
	// A snippet cut short may have lost the closing part.
	assert.equal(plainSnippet('<![CDATA[Hello…'), 'Hello…')
})

test('brackets the author opened stay at the end too', () => {
	assert.equal(plainSnippet('Use Foo[Bar[0]]>'), 'Use Foo[Bar[0]]>')
	assert.equal(plainSnippet('See [1] world]]>'), 'See [1] world')
})

test('a CDATA closer left behind by the feed parser goes', () => {
	assert.equal(plainSnippet('world]]>'), 'world')
	assert.equal(plainSnippet('Intro //]]>'), 'Intro')
	assert.equal(plainSnippet('Intro //]]></script> '), 'Intro')
})

test('rarer markup goes too', () => {
	assert.equal(
		plainSnippet(
			'<!DOCTYPE html><center>Sale</center><o:p></o:p> <amp-img src="a"/>now<wbr>',
		),
		'Sale now',
	)
	assert.equal(
		plainSnippet('see <https://a.example> for more'),
		'see <https://a.example> for more',
	)
})

test('a length is told in whole minutes, and nothing while unknown', () => {
	for (const [lengthSeconds, text] of [
		[20, m.length(0, 1)],
		[480, m.length(0, 8)],
		[3600, m.length(1, 0)],
		[4800, m.length(1, 20)],
		[undefined, ''],
	] as const)
		assert.equal(postLength({ lengthSeconds }), text)
	assert.equal(postLength({ lengthSeconds: 20, short: true }), '')
})

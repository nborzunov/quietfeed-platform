import assert from 'node:assert/strict'
import { test } from 'node:test'
import { plainSnippet } from './text.ts'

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

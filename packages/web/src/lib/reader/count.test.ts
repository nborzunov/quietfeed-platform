import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatCount, isCapped } from './count.ts'

test('counts show exactly up to 99 and cap above it', () => {
	assert.equal(formatCount(1), '1')
	assert.equal(formatCount(99), '99')
	assert.equal(formatCount(100), '99+')
	assert.equal(formatCount(12345), '99+')
	assert.equal(isCapped(99), false)
	assert.equal(isCapped(100), true)
})

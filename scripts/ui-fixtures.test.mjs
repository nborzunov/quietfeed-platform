import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isFixtureApiUrl } from '../tests/ui/fixtures.ts'

test('fixture interception covers API paths, not source modules or external sites', () => {
	for (const value of [
		'/auth/me',
		'/auth/sign-in/request',
		'/feed',
		'/feed/items',
		'/settings',
		'/settings/digest',
	])
		assert.equal(isFixtureApiUrl(new URL(value, 'http://127.0.0.1:5187')), true)
	for (const value of ['/src/lib/auth/state.ts', '/feedback', '/sign-in'])
		assert.equal(
			isFixtureApiUrl(new URL(value, 'http://127.0.0.1:5187')),
			false,
		)
	assert.equal(isFixtureApiUrl(new URL('https://example.com/auth/me')), false)
	assert.equal(
		isFixtureApiUrl(
			new URL('http://127.0.0.1:6000/auth/me'),
			'http://127.0.0.1:6000',
		),
		true,
	)
})

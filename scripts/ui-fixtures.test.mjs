import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apiRoutePath, isFixtureApiUrl } from '../tests/ui/fixtures.ts'

test('fixture interception covers /api paths, not pages, source modules or external sites', () => {
	for (const value of [
		'/api/auth/me',
		'/api/auth/sign-in/request',
		'/api/feed',
		'/api/feed/items',
		'/api/settings',
		'/api/settings/digest',
		'/api/notifications',
		'/api/notifications/n-1/read',
		'/api/events',
	])
		assert.equal(isFixtureApiUrl(new URL(value, 'http://127.0.0.1:5187')), true)
	for (const value of [
		'/src/lib/auth/state.ts',
		'/feedback',
		'/sign-in',
		'/settings',
		'/auth/me',
		'/apifeed',
		'/notifications',
		'/api/eventsource',
	])
		assert.equal(
			isFixtureApiUrl(new URL(value, 'http://127.0.0.1:5187')),
			false,
		)
	assert.equal(
		isFixtureApiUrl(new URL('https://example.com/api/auth/me')),
		false,
	)
	assert.equal(
		isFixtureApiUrl(
			new URL('http://127.0.0.1:6000/api/auth/me'),
			'http://127.0.0.1:6000',
		),
		true,
	)
	assert.equal(
		apiRoutePath(new URL('http://127.0.0.1:5187/api/settings/digest?x=1')),
		'/settings/digest',
	)
})

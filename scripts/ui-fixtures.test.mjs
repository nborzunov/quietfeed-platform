import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import {
	apiRoutePath,
	fixtureOrigin,
	isFixtureApiUrl,
} from '../tests/ui/fixtures.ts'

test('every browser spec runs with the mock guard of tests/ui/test.ts', () => {
	const directory = new URL('../tests/ui/', import.meta.url)
	const specs = readdirSync(directory).filter((name) =>
		name.endsWith('.spec.ts'),
	)
	assert.ok(specs.length > 0)
	const unguarded = specs.filter((name) => {
		const text = readFileSync(new URL(name, directory), 'utf8')
		return (
			// Playwright's own `test` checks no mocks; importing its types is fine.
			/import (?!type\b)[^;]*?from '@playwright\/test'/.test(text) ||
			!/from '\.\/test(\.ts)?'/.test(text) ||
			// A context made by hand has no guard either.
			/\.newContext\(/.test(text)
		)
	})
	assert.deepEqual(unguarded, [], "import test and expect from './test'")
})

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
		assert.equal(isFixtureApiUrl(new URL(value, fixtureOrigin)), true)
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
		assert.equal(isFixtureApiUrl(new URL(value, fixtureOrigin)), false)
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
		apiRoutePath(new URL('/api/settings/digest?x=1', fixtureOrigin)),
		'/settings/digest',
	)
})

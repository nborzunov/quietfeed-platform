import assert from 'node:assert/strict'
import { test } from 'node:test'
import { preflight } from './preflight.mjs'

test('reports runtime and database prerequisites together before verification starts', () => {
	const errors = preflight('verify', { nodeVersion: '20.20.2', env: {} })
	assert.equal(errors.length, 2)
	assert.match(errors.join(' '), /Node 24/)
	assert.match(errors.join(' '), /TEST_DATABASE_URL/)
})
test('build and test modes require only their own prerequisites', () => {
	assert.deepEqual(preflight('test', { nodeVersion: '24.9.0', env: {} }), [])
	assert.equal(preflight('build', { nodeVersion: '24.9.0', env: {} }).length, 1)
	assert.deepEqual(
		preflight('build', {
			nodeVersion: '24.9.0',
			env: { DATABASE_URL: 'postgres://fixture' },
		}),
		[],
	)
	assert.deepEqual(
		preflight('verify', {
			nodeVersion: '24.9.0',
			env: { TEST_DATABASE_URL: 'postgres://disposable' },
		}),
		[],
	)
})

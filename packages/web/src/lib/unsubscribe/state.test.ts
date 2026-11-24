import assert from 'node:assert/strict'
import { test } from 'node:test'
import { messages as m } from '../i18n/en.ts'
import { get } from 'svelte/store'
import { ApiError, type UnsubscribeResult } from '../api.ts'
import { createUnsubscribeState } from './state.ts'

const source: UnsubscribeResult = {
	purpose: 'source_email',
	rssLink: 'https://example.com/feed.xml',
	feedTitle: 'Example',
}

test('nothing changes until the reader confirms', async () => {
	const applied: string[] = []
	const flow = createUnsubscribeState({
		token: ' t1 ',
		preview: async () => source,
		apply: async (token) => {
			applied.push(token)
			return source
		},
	})
	assert.equal(get(flow).phase, 'loading')
	await flow.load()
	assert.equal(get(flow).phase, 'confirm')
	assert.deepEqual(get(flow).result, source)
	assert.deepEqual(applied, [])
	await flow.confirm()
	assert.equal(get(flow).phase, 'done')
	assert.deepEqual(applied, ['t1'])
	await flow.confirm()
	assert.deepEqual(applied, ['t1'])
})

test('a missing or rejected link shows the invalid state', async () => {
	const missing = createUnsubscribeState({ token: null })
	assert.equal(get(missing).phase, 'invalid')

	const rejected = createUnsubscribeState({
		token: 'bad',
		preview: async () => {
			throw new ApiError(400, 'invalid-token')
		},
	})
	await rejected.load()
	assert.equal(get(rejected).phase, 'invalid')
	assert.equal(get(rejected).message, '')
})

test('an API failure keeps the step and Retry repeats it', async () => {
	let failures = 1
	let applies = 0
	const flow = createUnsubscribeState({
		token: 't',
		preview: async () => source,
		apply: async () => {
			applies += 1
			if (failures-- > 0) throw new ApiError(503, 'unavailable')
			return source
		},
	})
	await flow.load()
	await flow.confirm()
	assert.equal(get(flow).phase, 'error')
	assert.equal(get(flow).message, m.errors.unavailable)
	assert.deepEqual(get(flow).result, source)
	await flow.retry()
	assert.equal(get(flow).phase, 'done')
	assert.equal(applies, 2)
})

test('disposing ignores a pending response', async () => {
	let resolve!: (value: UnsubscribeResult) => void
	const flow = createUnsubscribeState({
		token: 't',
		preview: () => new Promise((done) => (resolve = done)),
	})
	const loading = flow.load()
	flow.dispose()
	resolve(source)
	await loading
	assert.equal(get(flow).phase, 'loading')
})

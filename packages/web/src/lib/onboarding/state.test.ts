import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import { createOnboarding } from './state.ts'

const first = 'https://example.com/feed'
const second = 'https://other.example/feed'

function memoryStorage() {
	const values = new Map<string, string>()
	return {
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => void values.set(key, value),
	}
}

function opened(storage = memoryStorage(), user = 'reader') {
	const onboarding = createOnboarding(storage)
	onboarding.open(user)
	return onboarding
}

test('the first Subscription is guided until one of its Posts opens', () => {
	const onboarding = opened()
	assert.equal(get(onboarding).step, 'subscribe')
	onboarding.subscribed(first, { libraryWasEmpty: true })
	assert.deepEqual(get(onboarding), { step: 'open-post', sources: [first] })
	onboarding.openedPost(second)
	assert.equal(get(onboarding).step, 'open-post')
	onboarding.openedPost(first)
	assert.deepEqual(get(onboarding), { step: 'done', sources: [] })
})

test('a Subscription added before the first Post opens is guided too', () => {
	const onboarding = opened()
	onboarding.subscribed(first, { libraryWasEmpty: true })
	onboarding.subscribed(second, { libraryWasEmpty: false })
	onboarding.subscribed(second, { libraryWasEmpty: false })
	assert.deepEqual(get(onboarding).sources, [first, second])
	onboarding.openedPost(second)
	assert.equal(get(onboarding).step, 'done')
})

test('a reader who already has a library is never guided', () => {
	const onboarding = opened()
	onboarding.subscribed(second, { libraryWasEmpty: false })
	assert.deepEqual(get(onboarding), { step: 'subscribe', sources: [] })
	onboarding.openedPost(first)
	assert.equal(get(onboarding).step, 'done')
	onboarding.subscribed(first, { libraryWasEmpty: true })
	assert.equal(get(onboarding).step, 'done')
})

test('progress is kept per account and survives a new visit', () => {
	const storage = memoryStorage()
	opened(storage).subscribed(first, { libraryWasEmpty: true })
	const returning = opened(storage)
	assert.deepEqual(get(returning), { step: 'open-post', sources: [first] })
	returning.open('someone-else')
	assert.deepEqual(get(returning), { step: 'subscribe', sources: [] })
	returning.open('reader')
	returning.openedPost(first)
	assert.equal(get(opened(storage)).step, 'done')
})

test('opening again picks up what another tab finished', () => {
	const storage = memoryStorage()
	const here = opened(storage)
	here.subscribed(first, { libraryWasEmpty: true })
	opened(storage).openedPost(first)
	here.open('reader')
	assert.equal(get(here).step, 'done')
})

test('without storage, or with a broken record, the guide works for the visit', () => {
	const broken = {
		getItem: () => {
			throw new Error('blocked')
		},
		setItem: () => {
			throw new Error('blocked')
		},
	}
	const onboarding = createOnboarding(broken)
	onboarding.open('reader')
	onboarding.subscribed(first, { libraryWasEmpty: true })
	onboarding.open('reader')
	assert.deepEqual(get(onboarding).sources, [first])

	for (const record of ['null', '{', '{"step":"open-post"}', '{"step":"x"}']) {
		const garbled = createOnboarding({ getItem: () => record, setItem() {} })
		garbled.open('reader')
		assert.deepEqual(get(garbled), { step: 'subscribe', sources: [] })
	}
})

test('a tab that is behind never undoes a finished first run', () => {
	const storage = memoryStorage()
	const behind = opened(storage)
	behind.subscribed(first, { libraryWasEmpty: true })
	opened(storage).openedPost(first)
	behind.subscribed(second, { libraryWasEmpty: false })
	assert.equal(get(behind).step, 'done')
	assert.equal(get(opened(storage)).step, 'done')
})

test('a first Subscription that is gone no longer holds the guide open', () => {
	const onboarding = opened()
	onboarding.subscribed(first, { libraryWasEmpty: true })
	onboarding.subscribed(second, { libraryWasEmpty: false })
	onboarding.library([second])
	assert.deepEqual(get(onboarding), { step: 'open-post', sources: [second] })
	onboarding.library([])
	assert.deepEqual(get(onboarding), { step: 'subscribe', sources: [] })
	// Reading something else then means the reader already knows how.
	onboarding.library(['https://elsewhere.example/feed'])
	onboarding.openedPost('https://elsewhere.example/feed')
	assert.equal(get(onboarding).step, 'done')
	onboarding.library([])
	assert.equal(get(onboarding).step, 'done')
})

test('Subscriptions asked for before a Source was added never drop it', () => {
	const storage = memoryStorage()
	const askedAt = Date.now() - 1000
	opened(storage).subscribed(first, { libraryWasEmpty: true })
	const behind = opened(storage)
	behind.library([], askedAt)
	assert.deepEqual(get(behind), { step: 'open-post', sources: [first] })
	behind.library([], Date.now())
	assert.equal(get(behind).step, 'subscribe')
})

test('a tab that missed an unsubscribe still guides the next Source', () => {
	const storage = memoryStorage()
	const behind = opened(storage)
	behind.subscribed(first, { libraryWasEmpty: true })
	opened(storage).library([])
	behind.subscribed(second, { libraryWasEmpty: false })
	assert.deepEqual(get(behind), { step: 'open-post', sources: [second] })
})

test('a device clock that was ahead does not freeze the guide', () => {
	const record = JSON.stringify({
		step: 'open-post',
		sources: [first],
		addedAt: Date.now() + 86_400_000,
	})
	const onboarding = createOnboarding({ getItem: () => record, setItem() {} })
	onboarding.open('reader')
	onboarding.library([])
	assert.equal(get(onboarding).step, 'subscribe')
})

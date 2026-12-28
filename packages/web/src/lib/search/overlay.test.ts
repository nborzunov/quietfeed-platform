import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'
import { get } from 'svelte/store'
import type { SearchRequest, SearchResultPage } from '../api.ts'
import { createSearchOverlay } from './overlay.ts'
import { TYPING_PAUSE_MS } from './place.ts'

beforeEach(() => {
	mock.timers.reset()
	mock.timers.enable({ apis: ['setTimeout'] })
})

const settle = () => new Promise((done) => setImmediate(done))

function setup({ wide = true, found = ['a', 'b'] } = {}) {
	const asked: SearchRequest[] = []
	const visited: string[] = []
	let arrive = () => {}
	const overlay = createSearchOverlay({
		wide: () => wide,
		search: async (request) => {
			asked.push(request)
			return {
				results: found.map((postId) => ({
					post: { postId },
					title: [],
					excerpt: [],
				})),
				nextCursor: null,
				count: 2,
				approximate: false,
			} as unknown as SearchResultPage
		},
	})
	const stop = overlay.connect((href) => {
		visited.push(href)
		return new Promise((resolve) => (arrive = resolve))
	})
	return {
		find: (...ids: string[]) => void (found = ids),
		overlay,
		asked,
		visited,
		stop,
		arrive: async () => {
			arrive()
			await settle()
		},
		type: async (words: string) => {
			overlay.type(words)
			mock.timers.tick(TYPING_PAUSE_MS)
			await settle()
		},
	}
}

test('it searches for five results after a pause, and only while open', async () => {
	const { overlay, asked, type } = setup()
	overlay.request()
	assert.equal(get(overlay).open, true)
	overlay.type('ba')
	overlay.type('battery')
	assert.equal(asked.length, 0)
	await type('battery')
	assert.deepEqual(asked, [{ q: 'battery', limit: 5 }])

	overlay.type('later')
	overlay.close()
	mock.timers.tick(TYPING_PAUSE_MS)
	assert.equal(asked.length, 1)
})

test('opening again keeps the words and asks for fresh results', async () => {
	const { overlay, asked, type } = setup()
	overlay.request()
	await type('battery')
	overlay.close()
	overlay.request()
	assert.equal(get(overlay).typed, 'battery')
	assert.equal(asked.length, 2)
})

test('Up and Down choose a result; Enter opens it, or the page when none is chosen', async () => {
	const { overlay, visited, type, arrive } = setup()
	overlay.request()
	overlay.move(1)
	assert.equal(get(overlay).active, -1)
	await type('battery')
	overlay.move(1)
	overlay.move(1)
	overlay.move(1)
	assert.equal(get(overlay).active, 1)
	overlay.enter()
	// It stays until the page is there, and a second Enter changes nothing.
	assert.equal(get(overlay).open, true)
	assert.equal(get(overlay).leaving, true)
	overlay.enter()
	assert.deepEqual(visited, ['/search?q=battery&post=b'])
	await arrive()
	assert.equal(get(overlay).open, false)

	overlay.request()
	assert.equal(get(overlay).leaving, false)
	assert.equal(get(overlay).active, -1)
	await settle()
	overlay.move(1)
	overlay.move(-1)
	assert.equal(get(overlay).active, -1)
	// Words not searched for yet go along.
	overlay.type('battery pack')
	overlay.enter()
	assert.equal(visited.at(-1), '/search?q=battery+pack')
})

test('new words let go of the chosen result', async () => {
	const { overlay, type } = setup()
	overlay.request()
	await type('battery')
	overlay.move(1)
	overlay.type('batter')
	assert.equal(get(overlay).active, -1)
})

test('newer results keep the chosen Post, not its place in the list', async () => {
	const { overlay, visited, type, find } = setup()
	overlay.request()
	await type('bat')
	// The earlier results stay until the newer search answers.
	overlay.type('batt')
	overlay.move(1)
	find('new', 'other', 'a')
	mock.timers.tick(TYPING_PAUSE_MS)
	await settle()
	assert.equal(get(overlay).active, 2)

	overlay.type('batte')
	overlay.move(1)
	find('b')
	mock.timers.tick(TYPING_PAUSE_MS)
	await settle()
	assert.equal(get(overlay).active, -1)
	overlay.enter()
	assert.deepEqual(visited, ['/search?q=batte'])
})

test('a phone goes to the page, and the search page answers itself', () => {
	const phone = setup({ wide: false })
	phone.overlay.request()
	assert.deepEqual(phone.visited, ['/search'])
	assert.equal(get(phone.overlay).open, false)

	const desk = setup()
	let focused = 0
	const leavePage = desk.overlay.onPage(() => (focused += 1))
	desk.overlay.request()
	assert.equal(focused, 1)
	assert.equal(get(desk.overlay).open, false)
	leavePage()
	desk.overlay.request()
	assert.equal(get(desk.overlay).open, true)
})

test('signing out forgets the words and results', async () => {
	const { overlay, stop, type } = setup()
	overlay.request()
	await type('battery')
	stop()
	assert.equal(get(overlay).open, false)
	assert.equal(get(overlay).typed, '')
	assert.deepEqual(get(overlay.results).results, [])
})

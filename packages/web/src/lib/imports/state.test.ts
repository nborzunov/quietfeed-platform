import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import { ApiError, type ImportRun } from '../api.ts'
import { messages as m } from '../i18n/en.ts'
import type { ImportProgressEvent } from '../realtime/events.ts'
import { createImportState } from './state.ts'

const run = (change: Partial<ImportRun> = {}): ImportRun => ({
	id: 'r1',
	startedAt: '2026-12-28T12:00:00.000Z',
	total: 3,
	done: 0,
	subscribed: 0,
	alreadySubscribed: 0,
	failed: 0,
	entries: [],
	...change,
})
const finishedRun = run({
	finishedAt: '2026-12-28T12:01:00.000Z',
	done: 3,
	subscribed: 2,
	failed: 1,
})
const file = (text = '<opml/>', size = text.length) => ({
	name: 'feeds.opml',
	size,
	text: async () => text,
})

type Overrides = NonNullable<Parameters<typeof createImportState>[0]>

function setup(overrides: Overrides = {}) {
	const shown: string[] = []
	const server = { run: null as ImportRun | null }
	const seen = { reloads: 0 }
	let progress: (event: ImportProgressEvent) => void = () => {}
	let refetch = () => {}
	const state = createImportState({
		preview: async () => ({ feeds: 3, groups: 1, alreadySubscribed: 0 }),
		start: async () => (server.run = run()),
		retry: async () => (server.run = run({ done: 2, subscribed: 2 })),
		load: async () => server.run,
		toasts: {
			success: (message) => shown.push(message),
			error: (message) => shown.push(`error: ${message}`),
		},
		realtime: {
			on: (_name, handler) => {
				progress = handler as typeof progress
				return () => {}
			},
			onRefetch: (handler) => {
				refetch = handler
				return () => {}
			},
		},
		...overrides,
	})
	const release = state.connect(async () => void seen.reloads++)
	const push = async (change: Partial<ImportProgressEvent>) => {
		progress({
			userId: 'u',
			runId: 'r1',
			state: 'running',
			total: 3,
			done: 0,
			subscribed: 0,
			alreadySubscribed: 0,
			failed: 0,
			...change,
		})
		await new Promise(setImmediate)
	}
	return {
		state,
		view: () => get(state),
		server,
		shown,
		seen,
		push,
		release,
		refetch: async () => {
			refetch()
			await new Promise(setImmediate)
		},
	}
}

test('a file is summed up, confirmed, and its report follows the import live', async () => {
	const { state, view, push, server, shown, seen } = setup()
	await state.openDialog()
	await state.confirm()
	assert.equal(view().step, 'file', 'nothing is imported without a file')
	await state.pick(file())
	assert.deepEqual(view().summary, {
		feeds: 3,
		groups: 1,
		alreadySubscribed: 0,
	})
	await state.confirm()
	assert.equal(view().step, 'report')
	await push({ done: 2, subscribed: 2 })
	assert.equal(view().run?.done, 2)
	await push({ done: 1, subscribed: 1 })
	assert.equal(view().run?.done, 2, 'a late event does not turn it back')
	server.run = finishedRun
	await push({ state: 'finished', done: 3, subscribed: 2, failed: 1 })
	assert.deepEqual(view().run, finishedRun)
	assert.equal(seen.reloads, 1)
	assert.deepEqual(shown, [], 'the open report says it already')
})

test('an import that finishes while the reader is elsewhere shows one toast', async () => {
	const { state, push, server, shown, refetch, seen } = setup()
	await state.openDialog()
	await state.pick(file())
	await state.confirm()
	state.requestClose()
	server.run = finishedRun
	await push({ state: 'finished' })
	await refetch()
	assert.deepEqual(shown, [m.toast.imported(finishedRun)])
	assert.equal(seen.reloads, 1)
})

test('without live events the end is found when the page asks again', async () => {
	const { state, server, shown, refetch } = setup()
	await state.openDialog()
	await state.pick(file())
	await state.confirm()
	state.requestClose()
	await refetch()
	assert.deepEqual(shown, [])
	server.run = finishedRun
	await refetch()
	assert.deepEqual(shown, [m.toast.imported(finishedRun)])
})

test('closing with a file picked asks first; without one, or on the report, it closes', async () => {
	const { state, view } = setup()
	await state.openDialog()
	state.requestClose()
	assert.equal(view().open, false)
	await state.openDialog()
	await state.pick(file())
	state.requestClose()
	assert.deepEqual([view().open, view().discarding], [true, true])
	state.keepEditing()
	assert.equal(view().discarding, false)
	state.requestClose()
	state.discard()
	assert.equal(view().open, false)
	assert.ok(view().summary, 'the content stays while the dialog closes')
	await state.openDialog()
	assert.equal(view().summary, null)
	await state.confirm()
	assert.equal(view().step, 'file', 'a discarded file is not imported')
})

test('a refused file says why, and another can be picked', async () => {
	let refuse = true
	const { state, view } = setup({
		preview: async () => {
			if (refuse) throw new ApiError(400, 'invalid-import-file')
			return { feeds: 1, groups: 0, alreadySubscribed: 0 }
		},
	})
	await state.openDialog()
	await state.pick(file())
	assert.equal(view().message, m.errors.invalidImportFile)
	assert.equal(view().summary, null)
	await state.pick(file('', 50_000_000))
	assert.equal(view().message, m.errors.importTooLarge)
	refuse = false
	await state.pick(file())
	assert.equal(view().message, '')
	assert.equal(view().summary?.feeds, 1)
})

test('opening shows a running import; a finished one can be looked at and tried again', async () => {
	const { state, view, server } = setup()
	server.run = run({ done: 1 })
	await state.openDialog()
	assert.equal(view().step, 'report')
	state.requestClose()
	server.run = finishedRun
	await state.openDialog()
	server.run = finishedRun
	state.importAnother()
	assert.equal(view().step, 'file')
	state.showReport()
	assert.equal(view().step, 'report')
	await state.retry()
	assert.equal(view().run?.finishedAt, undefined)
})

test('signing out forgets the import', async () => {
	const { state, view, release } = setup()
	await state.openDialog()
	await state.pick(file())
	release()
	assert.deepEqual(
		[view().open, view().summary, view().run],
		[false, null, null],
	)
})

test('a slow file given up for another never takes its place', async () => {
	let readSlow = (_: string) => {}
	const started: string[] = []
	const { state, view } = setup({
		preview: async (text) => ({
			feeds: text === 'slow' ? 9 : 3,
			groups: 0,
			alreadySubscribed: 0,
		}),
		start: async (text) => {
			started.push(text)
			return run()
		},
	})
	await state.openDialog()
	const slow = state.pick({
		...file('slow'),
		text: () => new Promise((resolve) => (readSlow = resolve)),
	})
	state.requestClose()
	await state.openDialog()
	await state.pick(file('quick'))
	readSlow('slow')
	await slow
	assert.equal(view().summary?.feeds, 3)
	await state.confirm()
	assert.deepEqual(started, ['quick'])
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import { ApiError, type MuteRule } from '../api.ts'
import { messages as m } from '../i18n/en.ts'
import {
	cleanPhrase,
	createMuting,
	MAX_MUTE_PHRASE_LENGTH,
	scopeText,
} from './state.ts'

const blog = 'https://blog.example/feed'
const rule = (change: Partial<MuteRule> = {}): MuteRule => ({
	id: 'r1',
	phrase: 'giveaway',
	field: 'title',
	scope: { kind: 'all' },
	expired: false,
	mutedCount: 2,
	...change,
})

type Overrides = NonNullable<Parameters<typeof createMuting>[0]>
const settle = () => new Promise(setImmediate)

function setup(overrides: Overrides = {}) {
	const calls: unknown[][] = []
	const shown: { message: string; undo?: () => void }[] = []
	const seen = { changes: 0 }
	const record =
		<T>(name: string, answer: T) =>
		async (...args: unknown[]) => {
			calls.push([name, ...args])
			return answer
		}
	const muting = createMuting({
		list: async () => [rule()],
		create: record('create', { ruleId: 'r2', batchId: 'b1', count: 3 }),
		edit: record('edit', undefined),
		remove: record('remove', { unmuted: 2 }),
		unmute: record('unmute', undefined),
		hideShorts: record('hideShorts', { muted: { batchId: 'b2', count: 1 } }),
		markPostsUnread: record('unread', { count: 1 }),
		feeds: async () => [
			{
				rssLink: blog,
				feedTitle: 'A blog',
				postCount: 0,
				unreadCount: 0,
				notify: false,
				notifyEmail: false,
				notifyPush: false,
			},
		],
		topics: async () => ({
			topics: [
				{ id: 'in', parentId: 'out', name: 'Inner', position: 0 },
				{ id: 'out', parentId: null, name: 'Outer', position: 0 },
			],
			subscriptions: [],
			revision: 'one',
		}),
		toasts: {
			success: (message, options) => shown.push({ message, ...options }),
			error: (message) => shown.push({ message: `error: ${message}` }),
		},
		...overrides,
	})
	const release = muting.connect('reader')
	muting.onChanged(() => seen.changes++)
	return { muting, view: () => get(muting), calls, shown, seen, release }
}

test('a new rule from a Subscription starts in its scope, and Undo restores its Posts', async () => {
	const { muting, view, calls, shown, seen } = setup()
	muting.startRule({ rssLink: blog, title: 'A blog' })
	assert.deepEqual(
		view().form.options.subscriptions.map(({ label }) => label),
		['A blog'],
	)
	await settle()
	assert.deepEqual(
		view().form.options.topics.map(({ label, depth }) => [label, depth]),
		[
			['Outer', 0],
			['Inner', 1],
		],
	)
	assert.equal(view().form.options.subscriptions.length, 1)
	muting.change({ phrase: 'giveaway ', duration: '7d' })
	await muting.save()
	assert.deepEqual(calls, [
		[
			'create',
			{
				phrase: 'giveaway',
				field: 'title',
				scope: { kind: 'subscription', rssLink: blog },
				duration: '7d',
			},
		],
	])
	assert.equal(view().form.open, false)
	assert.equal(seen.changes, 1)
	assert.equal(shown[0]!.message, m.toast.ruleCreated('giveaway', 3))
	shown[0]!.undo!()
	await settle()
	assert.deepEqual(calls[1], ['unread', 'reader', 'b1'])
	assert.equal(seen.changes, 2)
})

test('a rule that muted nothing offers no Undo', async () => {
	const { muting, shown } = setup({
		create: async () => ({ ruleId: 'r2', batchId: 'b1', count: 0 }),
	})
	muting.startRule()
	muting.change({ phrase: 'x' })
	await muting.save()
	assert.equal(shown[0]!.undo, undefined)
})

test('a phrase is one line within the length the API takes', () => {
	assert.equal(cleanPhrase('  big\n\tnews '), 'big news ')
	const long = cleanPhrase('🙂'.repeat(MAX_MUTE_PHRASE_LENGTH + 1))
	assert.equal([...long].length, MAX_MUTE_PHRASE_LENGTH)
})

test('an empty phrase and a failed save show in the form, which keeps its text', async () => {
	const { muting, view, calls, shown } = setup({
		create: async () => {
			throw new ApiError(409, 'too-many-mute-rules')
		},
	})
	muting.startRule()
	await muting.save()
	assert.equal(view().form.message, m.errors.invalidMuteRule)
	assert.equal(calls.length, 0)
	muting.change({ phrase: 'news' })
	assert.equal(view().form.message, '')
	await muting.save()
	const { open, saving, message, draft } = view().form
	assert.deepEqual([open, saving, draft.phrase], [true, false, 'news'])
	assert.equal(message, m.errors.tooManyMuteRules)
	assert.deepEqual(shown, [])
})

test('closing asks only when something was changed', () => {
	const { muting, view } = setup()
	muting.startRule()
	muting.requestClose()
	assert.equal(view().form.open, false)
	muting.startRule()
	muting.change({ phrase: 'news' })
	muting.requestClose()
	assert.deepEqual([view().form.open, view().form.discarding], [true, true])
	muting.keepEditing()
	assert.equal(view().form.draft.phrase, 'news')
	muting.requestClose()
	muting.discard()
	assert.equal(view().form.open, false)
	muting.startRule()
	assert.equal(view().form.draft.phrase, '')
})

test('editing keeps the end of a rule unless another is picked', async () => {
	const { muting, view, calls } = setup()
	const ending = rule({ expiresAt: '2027-01-10T00:00:00.000Z' })
	muting.editRule(ending)
	assert.equal(view().form.draft.duration, 'keep')
	muting.change({ phrase: 'news' })
	await muting.save()
	const kept = { phrase: 'news', field: 'title', scope: { kind: 'all' } }
	assert.deepEqual(calls[0], ['edit', 'r1', kept])
	muting.editRule(ending)
	muting.change({ duration: '30d' })
	await muting.save()
	assert.deepEqual(calls[1]![2], {
		...kept,
		phrase: 'giveaway',
		duration: '30d',
	})
})

test('a rule whose Topic is gone keeps that scope in the form', () => {
	const { muting, view, calls } = setup()
	const orphan = rule({ scope: { kind: 'topic', topicId: null } })
	muting.editRule(orphan)
	assert.deepEqual(
		view().form.options.topics.map(({ label }) => label),
		[m.muting.deletedTopic],
	)
	void muting.save()
	assert.deepEqual((calls[0]![2] as MuteRule).scope, orphan.scope)
	assert.equal(scopeText(orphan), m.muting.deletedTopic)
})

test('deleting asks first, then drops the rule', async () => {
	const { muting, view, calls, shown, seen } = setup()
	await muting.load()
	muting.requestDelete(view().rules![0]!)
	assert.equal(calls.length, 0)
	await muting.confirmDelete()
	assert.deepEqual(calls, [['remove', 'r1']])
	assert.deepEqual(view().rules, [])
	assert.equal(shown[0]!.message, m.toast.ruleDeleted('giveaway', 2))
	assert.equal(seen.changes, 1)
})

test('Undo of Hide Shorts restores the Shorts and turns the switch off', async () => {
	const { muting, calls, shown } = setup()
	await muting.hideShorts({ rssLink: blog, title: 'A blog' }, true)
	assert.equal(shown[0]!.message, m.toast.shortsHidden('A blog', 1))
	shown[0]!.undo!()
	await settle()
	assert.deepEqual(calls, [
		['hideShorts', blog, true],
		['unread', 'reader', 'b2'],
		['hideShorts', blog, false],
	])
})

test('a failed unmute is a toast; signing out drops late answers', async () => {
	const failing = setup({
		unmute: async () => {
			throw new ApiError(404, 'post-not-found')
		},
	})
	await failing.muting.unmutePost('p1')
	assert.match(failing.shown[0]!.message, /^error: /)
	assert.equal(failing.view().busy, false)

	const { muting, view, shown, seen, release } = setup()
	const unmuting = muting.unmutePost('p1')
	const loading = muting.load()
	release()
	await Promise.all([unmuting, loading])
	assert.deepEqual([shown.length, seen.changes], [0, 0])
	assert.equal(view().rules, null)
})

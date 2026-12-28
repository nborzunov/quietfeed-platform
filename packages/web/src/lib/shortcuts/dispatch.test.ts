import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deviceBindings, type PrimaryModifier } from './device.ts'
import { createShortcutDispatcher, type ShortcutKeyEvent } from './dispatch.ts'

function setup(custom = {}, modifier: PrimaryModifier = 'ctrl') {
	let time = 0
	let blocked = false
	const pending: (string | null)[] = []
	const dispatcher = createShortcutDispatcher({
		bindings: () => deviceBindings(custom, modifier),
		blocked: () => blocked,
		onPending: (step) => pending.push(step),
		now: () => time,
	})
	const fired: string[] = []
	const press = (
		key: string,
		extra: Partial<ShortcutKeyEvent> = {},
	): { handled: boolean; prevented: boolean } => {
		let prevented = false
		const handled = dispatcher.handle({
			key,
			code: '',
			ctrlKey: false,
			altKey: false,
			shiftKey: key.length === 1 && key !== key.toLowerCase(),
			metaKey: false,
			isComposing: false,
			repeat: false,
			target: { tagName: 'BODY', isContentEditable: false },
			preventDefault: () => {
				prevented = true
			},
			...extra,
		})
		return { handled, prevented }
	}
	return {
		dispatcher,
		fired,
		pending,
		press,
		advance: (ms: number) => {
			time += ms
		},
		block: (value: boolean) => {
			blocked = value
		},
		record: (id: string) => () => {
			fired.push(id)
		},
	}
}

test('a single key runs its action and keeps the browser from acting on it', () => {
	const { dispatcher, fired, press, record } = setup()
	dispatcher.use({ 'post.next': record('post.next') })
	assert.deepEqual(press('j'), { handled: true, prevented: true })
	assert.deepEqual(fired, ['post.next'])
})

test('a key with no handler here is left to the browser', () => {
	const { press } = setup()
	assert.deepEqual(press('j'), { handled: false, prevented: false })
})

test('two keys within a second run a sequence; later than that they do not', () => {
	const { dispatcher, fired, press, advance, record } = setup()
	dispatcher.use({
		'go.favorites': record('go.favorites'),
		'post.favorite': record('post.favorite'),
	})
	press('g')
	advance(900)
	press('f')
	assert.deepEqual(fired, ['go.favorites'])
	press('g')
	advance(1100)
	press('f')
	assert.deepEqual(fired, ['go.favorites', 'post.favorite'])
})

test('a held sequence waits for its second key; Escape or a click ends it', () => {
	const { dispatcher, fired, pending, press, advance, record } = setup()
	dispatcher.use({
		'go.favorites': record('go.favorites'),
		'post.close': record('post.close'),
	})
	press('g')
	dispatcher.hold()
	advance(5000)
	press('f')
	assert.deepEqual(fired, ['go.favorites'])
	assert.deepEqual(pending, ['g', null])
	press('g')
	dispatcher.hold()
	assert.deepEqual(press('Escape'), { handled: true, prevented: true })
	assert.deepEqual(fired, ['go.favorites'])
	press('g')
	dispatcher.cancel()
	press('f')
	assert.deepEqual(fired, ['go.favorites'])
	assert.deepEqual(pending, ['g', null, 'g', null, 'g', null])
})

test('chords match with their modifiers', () => {
	const { dispatcher, fired, press, record } = setup({
		'subscription.refresh': 'shift+r',
	})
	dispatcher.use({ 'subscription.refresh': record('refresh') })
	press('r')
	assert.deepEqual(fired, [])
	press('R', { shiftKey: true })
	assert.deepEqual(fired, ['refresh'])
})

test('typing in a field, held keys and blocked moments never fire', () => {
	const { dispatcher, fired, press, block, record } = setup()
	dispatcher.use({ 'post.next': record('post.next') })
	press('j', {
		target: { tagName: 'INPUT', type: 'search', isContentEditable: false },
	})
	press('j', { target: { tagName: 'TEXTAREA', isContentEditable: false } })
	press('j', { repeat: true })
	block(true)
	press('j')
	assert.deepEqual(fired, [])
})

test('the latest registration wins and unregistering restores the earlier one', () => {
	const { dispatcher, fired, press, record } = setup()
	dispatcher.use({ 'post.next': record('page') })
	const stop = dispatcher.use({ 'post.next': record('dialog') })
	press('j')
	stop()
	press('j')
	assert.deepEqual(fired, ['dialog', 'page'])
})

test('Space and the arrows are never taken by the reader shortcuts', () => {
	const { dispatcher, fired, press, record } = setup()
	dispatcher.use({ 'post.next': record('post.next') })
	assert.deepEqual(press(' '), { handled: false, prevented: false })
	assert.deepEqual(press('ArrowLeft'), { handled: false, prevented: false })
	assert.deepEqual(fired, [])
})

test('a handler that declines its key leaves it to the browser', () => {
	const { dispatcher, fired, press } = setup()
	let focused = false
	dispatcher.use({
		'playback.toggle': () => {
			if (!focused) return false
			fired.push('playback.toggle')
		},
	})
	// Space without the reader's focus keeps its default (pressing a button, scrolling).
	assert.deepEqual(press(' '), { handled: false, prevented: false })
	focused = true
	assert.deepEqual(press(' '), { handled: true, prevented: true })
	assert.deepEqual(fired, ['playback.toggle'])
})

const FILTER = { tagName: 'INPUT', type: 'search', isContentEditable: false }

test('global search opens while typing in a field, and no other action does', () => {
	const { dispatcher, fired, press, record } = setup(
		{ 'post.next': 'ctrl+j' },
		'ctrl',
	)
	dispatcher.use({
		'search.open': record('search.open'),
		'post.next': record('post.next'),
	})
	assert.deepEqual(press('k', { ctrlKey: true, target: FILTER }), {
		handled: true,
		prevented: true,
	})
	press('j', { ctrlKey: true, target: FILTER })
	assert.deepEqual(fired, ['search.open'])
})

test('a key for global search that types something is left to the field', () => {
	for (const [custom, extra] of [
		['e', {}],
		['shift+e', { shiftKey: true }],
		// AltGr, which types characters on many layouts, is Ctrl with Alt.
		['ctrl+alt+e', { ctrlKey: true, altKey: true }],
	] as const) {
		const { dispatcher, fired, press, record } = setup({
			'search.open': custom,
		})
		dispatcher.use({ 'search.open': record('search.open') })
		press('e', { ...extra, target: FILTER })
		assert.deepEqual(fired, [], custom)
		press('e', extra)
		assert.deepEqual(fired, ['search.open'], custom)
	}
})

test('mod+k is Command on Apple devices and Ctrl elsewhere', () => {
	for (const [modifier, pressed, other] of [
		['meta', { metaKey: true }, { ctrlKey: true }],
		['ctrl', { ctrlKey: true }, { metaKey: true }],
	] as const) {
		const { dispatcher, fired, press, record } = setup({}, modifier)
		dispatcher.use({ 'search.open': record('search.open') })
		press('k', other)
		assert.deepEqual(fired, [])
		press('k', pressed)
		assert.deepEqual(fired, ['search.open'])
	}
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
	followAddress,
	openNotice,
	openedHref,
	readNotice,
	type AppWindow,
} from './worker.ts'

const notice = {
	title: 'Increment',
	body: 'The quiet craft',
	url: '/?source=a&post=p1',
	notificationId: 'n1',
}

test('a push is read as the API writes it', () => {
	assert.deepEqual(readNotice(JSON.stringify(notice)), notice)
	for (const broken of [undefined, '', 'hello', 'null', '{"title":"x"}'])
		assert.equal(readNotice(broken), null)
})

test('a link that leaves the app opens its home page instead', () => {
	for (const url of [
		'https://evil.test/x',
		'//evil.test',
		'/\\evil.test',
		'javascript:alert(1)',
	])
		assert.equal(readNotice(JSON.stringify({ ...notice, url }))?.url, '/')
})

function windows(...list: Array<Partial<AppWindow> & { name: string }>) {
	const calls: string[] = []
	const app: AppWindow[] = list.map(({ name, ...window }) => ({
		focused: false,
		visible: false,
		focus: async () => void calls.push(`focus ${name}`),
		show: async (href) => {
			calls.push(`show ${name} ${href}`)
			return true
		},
		...window,
	}))
	return {
		calls,
		open: async (href: string) => void calls.push(`open ${href}`),
		windows: async () => app,
	}
}

test('a click focuses the tab in use and shows the target there', async () => {
	const env = windows({ name: 'old' }, { name: 'used', visible: true })
	await openNotice('/digests/d1', env)
	assert.deepEqual(env.calls, ['focus used', 'show used /digests/d1'])
})

test('without a tab, or when the tab doesn’t answer, a new one opens', async () => {
	const none = windows()
	await openNotice('/x', none)
	assert.deepEqual(none.calls, ['open /x'])

	const silent = windows({ name: 'a', show: async () => false })
	await openNotice('/x', silent)
	assert.deepEqual(silent.calls, ['focus a', 'open /x'])

	const gone = windows({ name: 'a', focus: () => Promise.reject(new Error()) })
	await openNotice('/x', gone)
	assert.deepEqual(gone.calls, ['open /x'])
})

test('the page follows only the worker’s own message', () => {
	assert.equal(
		openedHref({ type: 'push.open', href: '/digests/d1' }),
		'/digests/d1',
	)
	for (const other of [
		null,
		'x',
		{ type: 'other', href: '/x' },
		{ type: 'push.open' },
	])
		assert.equal(openedHref(other), null)
	assert.equal(
		openedHref({ type: 'push.open', href: 'https://evil.test' }),
		'/',
	)
})

test('a browser follows the address its push service replaced', async () => {
	const devices = [
		{ deviceId: 'here', endpoint: 'https://push.test/old' },
		{ deviceId: 'phone', endpoint: 'https://push.test/phone' },
	]
	const follow = async (
		old: string | undefined,
		remembered: string | undefined,
		saves = true,
	) => {
		const calls: string[] = []
		await followAddress(old, {
			remembered: async () => remembered,
			list: async () => ({ publicKey: 'KEY', devices }),
			subscribe: async (key) => {
				calls.push(`subscribe:${key}`)
				return { endpoint: 'https://push.test/new', keys: {} }
			},
			register: async ({ endpoint }) => {
				calls.push(`register:${endpoint}`)
				return saves
			},
			remove: async (deviceId) => void calls.push(`remove:${deviceId}`),
			remember: async (endpoint) => void calls.push(`remember:${endpoint}`),
		})
		return calls
	}
	const followed = [
		'subscribe:KEY',
		'register:https://push.test/new',
		'remember:https://push.test/new',
		'remove:here',
	]
	assert.deepEqual(await follow('https://push.test/old', undefined), followed)
	// Some browsers don't say which subscription ended.
	assert.deepEqual(await follow(undefined, 'https://push.test/old'), followed)
	// Not this account's browser: nothing to follow.
	assert.deepEqual(await follow('https://push.test/other', undefined), [])
	assert.deepEqual(await follow(undefined, undefined), [])
	// Not saved: what is remembered stays, so the next start registers it.
	assert.deepEqual(
		await follow('https://push.test/old', undefined, false),
		followed.slice(0, 2),
	)
})

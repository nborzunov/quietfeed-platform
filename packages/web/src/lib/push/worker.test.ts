import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openNotice, openedHref, readNotice, type AppWindow } from './worker.ts'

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

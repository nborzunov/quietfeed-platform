import assert from 'node:assert/strict'
import { test } from 'node:test'
import { get } from 'svelte/store'
import { ApiError, type PushDeviceView } from '../api.ts'
import { messages as m } from '../i18n/en.ts'
import { toasts } from '../toasts/toasts.ts'
import type { PushBrowser } from './browser.ts'
import { createPushState } from './state.ts'
import { device, fakeBrowser } from './testing.ts'

const clearToasts = () => {
	for (const { id } of get(toasts)) toasts.dismiss(id)
}

async function setup(
	options: Parameters<typeof fakeBrowser>[0] & {
		devices?: PushDeviceView[]
		down?: boolean
		/** What the check on opening the app changes. */
		settled?: (browser: PushBrowser) => Promise<void>
	} = {},
) {
	clearToasts()
	const fake = fakeBrowser(options)
	const api: string[] = []
	const down = () => {
		if (options.down) throw new ApiError(503, 'unavailable')
	}
	const push = createPushState('u1', {
		browser: fake.browser,
		settle: async () => options.settled?.(fake.browser),
		list: async () => ({ publicKey: 'KEY', devices: options.devices ?? [] }),
		register: async ({ endpoint }) => {
			api.push(`register:${endpoint}`)
			down()
			return device('here', endpoint)
		},
		remove: async (deviceId) => {
			api.push(`remove:${deviceId}`)
			down()
			return { ok: true }
		},
	})
	await push.load()
	return { ...fake, push, api, view: () => get(push) }
}

test('opening Settings never asks for permission', async () => {
	const { calls, view } = await setup({ devices: [device('phone')] })
	assert.deepEqual(calls, [])
	assert.equal(view().here, null)
	assert.deepEqual(
		view().others.map((d) => d.deviceId),
		['phone'],
	)
})

test('turning on asks, subscribes with the server’s key and registers this browser', async () => {
	const { push, calls, api, view } = await setup({ devices: [device('phone')] })
	assert.equal(await push.turnOn(), true)
	assert.deepEqual(calls, ['ask', 'subscribe:KEY'])
	assert.deepEqual(api, ['register:https://push.test/here'])
	assert.equal(view().here?.deviceId, 'here')
	assert.deepEqual(
		view().others.map((d) => d.deviceId),
		['phone'],
	)
	assert.equal(view().problem, null)
})

test('a refused permission registers nothing and says how to unblock', async () => {
	const { push, calls, api, view, setPermission } = await setup({
		answer: 'denied',
	})
	assert.equal(await push.turnOn(), false)
	assert.deepEqual([calls, api], [['ask'], []])
	assert.equal(view().problem, 'blocked')
	// Allowed again in the browser's own settings.
	setPermission('granted')
	assert.equal(view().problem, null)
})

test('the account’s channel turns on when some browser can get push', async () => {
	const here = await setup()
	assert.equal(await here.push.turnOnChannel(), true)
	const nobody = await setup({ answer: 'denied' })
	assert.equal(await nobody.push.turnOnChannel(), false)
	const phone = await setup({ answer: 'denied', devices: [device('phone')] })
	assert.equal(await phone.push.turnOnChannel(), true)
	assert.equal(phone.view().here, null)
})

test('a browser that already blocks says so before anything is pressed', async () => {
	const { view } = await setup({ permission: 'denied' })
	assert.equal(view().problem, 'blocked')
})

test('closing the browser’s question leaves Push off and invites another try', async () => {
	const { push, view } = await setup({ answer: 'default' })
	assert.equal(await push.turnOn(), false)
	assert.equal(view().problem, 'dismissed')
})

test('a browser without push is never asked', async () => {
	for (const support of ['unsupported', 'install'] as const) {
		const { push, calls, view } = await setup({ support })
		assert.equal(await push.turnOn(), false)
		assert.deepEqual(calls, [])
		assert.equal(view().problem, support)
	}
})

test('this browser is recognised by its push address and turns off here and at the API', async () => {
	const { push, calls, api, view, held } = await setup({
		permission: 'granted',
		holds: 'https://push.test/mine',
		devices: [device('mine'), device('phone')],
	})
	assert.equal(view().here?.deviceId, 'mine')
	await push.turnOff()
	assert.deepEqual([calls, api], [['unsubscribe'], ['remove:mine']])
	assert.equal(held(), null)
	assert.equal(view().here, null)
	assert.deepEqual(
		view().others.map((d) => d.deviceId),
		['phone'],
	)
})

test('a failure keeps the state and answers with a toast', async () => {
	const refused = await setup({ fails: true })
	assert.equal(await refused.push.turnOn(), false)
	assert.equal(refused.view().here, null)
	assert.equal(refused.view().busy, false)
	assert.deepEqual(
		get(toasts).map((toast) => toast.message),
		[m.push.turnOnFailed],
	)

	const down = await setup({
		permission: 'granted',
		holds: 'https://push.test/mine',
		devices: [device('mine')],
		down: true,
	})
	await down.push.turnOff()
	assert.equal(down.view().here?.deviceId, 'mine')
	assert.equal(down.held(), 'https://push.test/mine')
	assert.deepEqual(
		get(toasts).map((toast) => toast.message),
		[new ApiError(503, 'unavailable').message],
	)
	clearToasts()
})

test('another browser is removed only after confirming', async () => {
	const { push, api, view, calls } = await setup({
		devices: [device('phone'), device('work')],
	})
	push.askRemove(view().others[0]!)
	assert.equal(view().removing?.deviceId, 'phone')
	push.cancelRemove()
	await push.confirmRemove()
	assert.deepEqual(api, [])
	push.askRemove(view().others[0]!)
	await push.confirmRemove()
	assert.deepEqual([api, calls], [['remove:phone'], []])
	assert.equal(view().removing, null)
	assert.deepEqual(
		view().others.map((d) => d.deviceId),
		['work'],
	)
})

test('a failed removal stays open and says why', async () => {
	const { push, view } = await setup({ devices: [device('phone')], down: true })
	push.askRemove(view().others[0]!)
	await push.confirmRemove()
	assert.equal(view().removing?.deviceId, 'phone')
	assert.equal(view().removeMessage, new ApiError(503, 'unavailable').message)
	assert.equal(view().others.length, 1)
})

test('a registered browser remembers its account and address, until it turns off', async () => {
	const { push, remembered } = await setup()
	await push.turnOn()
	assert.deepEqual(remembered(), {
		accountId: 'u1',
		endpoint: 'https://push.test/here',
	})
	await push.turnOff()
	assert.equal(remembered(), null)
})

test('Settings lists the browsers after a replaced address is settled', async () => {
	const devices = [device('old')]
	const { view } = await setup({
		holds: 'https://push.test/new',
		devices,
		settled: async () => {
			devices.splice(0, 1, device('new'))
		},
	})
	assert.equal(view().here?.deviceId, 'new')
	assert.deepEqual(view().others, [])
})

test('Settings lists the browsers while push work elsewhere never ends', async () => {
	clearToasts()
	const devices = [device('phone')]
	let settled = () => {}
	const push = createPushState('u1', {
		browser: fakeBrowser({ holds: 'https://push.test/new' }).browser,
		waitMs: 5,
		settle: () => new Promise<void>((resolve) => (settled = resolve)),
		list: async () => ({ publicKey: 'KEY', devices: [...devices] }),
	})
	await push.load()
	assert.equal(get(push).status, 'ready')
	assert.equal(get(push).others.length, 1)
	// Once that work does end, its outcome shows without a reload.
	devices.push(device('new'))
	settled()
	await new Promise((resolve) => setTimeout(resolve, 5))
	assert.equal(get(push).here?.deviceId, 'new')
	assert.equal(get(push).others.length, 1)
})

test('turning on while push work still runs leaves no old entry of this browser', async () => {
	clearToasts()
	let devices = [device('old')]
	let settled = () => {}
	let registered = () => {}
	const fake = fakeBrowser({ holds: 'https://push.test/new' })
	const push = createPushState('u1', {
		browser: fake.browser,
		waitMs: 5,
		settle: () => new Promise<void>((resolve) => (settled = resolve)),
		list: async () => ({ publicKey: 'KEY', devices }),
		register: () =>
			new Promise((resolve) => (registered = () => resolve(device('new')))),
	})
	await push.load()
	assert.deepEqual(
		get(push).others.map((d) => d.deviceId),
		['old'],
	)
	const turningOn = push.turnOn()
	devices = [device('new')]
	settled()
	await new Promise((resolve) => setTimeout(resolve, 5))
	registered()
	await turningOn
	await new Promise((resolve) => setTimeout(resolve, 5))
	assert.equal(get(push).here?.deviceId, 'new')
	assert.deepEqual(get(push).others, [])
})

const soon = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms))

test('a browser whose address another tab is replacing is shown right once that ends', async () => {
	let devices = [device('old')]
	let otherTab = Promise.resolve()
	let finish = () => {}
	const push = createPushState('u1', {
		browser: {
			...fakeBrowser({ holds: 'https://push.test/new' }).browser,
			exclusive: async (work) => {
				await otherTab
				return work()
			},
		},
		settle: async () => {},
		list: async () => {
			// The other tab starts just before the list is read.
			otherTab = new Promise((resolve) => (finish = resolve))
			return { publicKey: 'KEY', devices }
		},
	})
	await push.load()
	assert.equal(get(push).status, 'ready')
	devices = [device('new')]
	finish()
	await soon()
	assert.equal(get(push).here?.deviceId, 'new')
	assert.deepEqual(get(push).others, [])
})

test('a list that fails or never comes is an error to retry, whatever else goes on', async () => {
	for (const list of [
		() => Promise.reject(new ApiError(503, 'unavailable')),
		() => new Promise<never>(() => {}),
	]) {
		const push = createPushState('u1', {
			browser: fakeBrowser().browser,
			waitMs: 5,
			listMs: 5,
			settle: () => new Promise(() => {}),
			list,
		})
		await Promise.race([push.load(), soon(200)])
		assert.equal(get(push).status, 'error')
	}
})

test('Settings lists the browsers also where the browser refuses the lock', async () => {
	const push = createPushState('u1', {
		browser: {
			...fakeBrowser().browser,
			exclusive: () => Promise.reject(new Error('SecurityError')),
		},
		settle: async () => {},
		list: async () => ({ publicKey: 'KEY', devices: [device('phone')] }),
	})
	await push.load()
	assert.equal(get(push).status, 'ready')
	assert.equal(get(push).others.length, 1)
})

test('a list that couldn’t be read again is read after the reader’s next change', async () => {
	clearToasts()
	let devices = [device('old'), device('phone')]
	let settled = () => {}
	let fails = false
	const push = createPushState('u1', {
		browser: fakeBrowser({ holds: 'https://push.test/new' }).browser,
		waitMs: 5,
		settle: () => new Promise<void>((resolve) => (settled = resolve)),
		list: async () => {
			if (fails) throw new ApiError(503, 'unavailable')
			return { publicKey: 'KEY', devices }
		},
		remove: async () => ({ ok: true }),
	})
	await push.load()
	fails = true
	settled()
	await soon()
	fails = false
	devices = [device('new')]
	push.askRemove(device('phone'))
	await push.confirmRemove()
	await soon()
	assert.equal(get(push).here?.deviceId, 'new')
	assert.deepEqual(get(push).others, [])
})

test('the list is never read while holding other tabs up', async () => {
	let locked = false
	const seen: boolean[] = []
	const push = createPushState('u1', {
		browser: {
			...fakeBrowser().browser,
			async exclusive(work) {
				locked = true
				try {
					return await work()
				} finally {
					locked = false
				}
			},
		},
		settle: async () => {},
		list: async () => {
			seen.push(locked)
			return { publicKey: 'KEY', devices: [] }
		},
	})
	await push.load()
	assert.deepEqual(seen, [false])
})

test('a registration whose answer was lost counts as turned on', async () => {
	clearToasts()
	const devices: PushDeviceView[] = []
	const push = createPushState('u1', {
		browser: fakeBrowser().browser,
		settle: async () => {},
		list: async () => ({ publicKey: 'KEY', devices: [...devices] }),
		register: async ({ endpoint }) => {
			devices.push(device('here', endpoint))
			throw new ApiError(503, 'unavailable')
		},
	})
	await push.load()
	// So the account's Push channel turns on with it.
	assert.equal(await push.turnOnChannel(), true)
	assert.equal(get(push).here?.deviceId, 'here')
	assert.deepEqual(get(toasts), [])
})

test('a list read between adding a new address and removing the old one is read again', async () => {
	let devices = [device('new'), device('old')]
	let finish = () => {}
	const otherTab = new Promise<void>((resolve) => (finish = resolve))
	let working = true
	const push = createPushState('u1', {
		browser: {
			...fakeBrowser({ holds: 'https://push.test/new' }).browser,
			idle: async () => !working,
			exclusive: async (work) => {
				await otherTab
				return work()
			},
		},
		settle: async () => {},
		list: async () => ({ publicKey: 'KEY', devices }),
	})
	await push.load()
	assert.equal(get(push).status, 'ready')
	devices = [device('new')]
	working = false
	finish()
	await soon()
	assert.deepEqual(get(push).others, [])
})

test('a removal whose answer was lost closes its question and leaves the list', async () => {
	const devices = [device('laptop'), device('phone')]
	const push = createPushState('u1', {
		browser: fakeBrowser().browser,
		settle: async () => {},
		list: async () => ({ publicKey: 'KEY', devices: [...devices] }),
		remove: async () => {
			devices.pop()
			throw new ApiError(503, 'unavailable')
		},
	})
	await push.load()
	push.askRemove(device('phone'))
	await push.confirmRemove()
	await soon()
	assert.equal(get(push).removing, null)
	assert.deepEqual(
		get(push).others.map((d) => d.deviceId),
		['laptop'],
	)
})

test('leaving Settings does not stop a new address from being registered', async (t) => {
	const browser = fakeBrowser({ holds: 'https://push.test/new' }).browser
	const requests: string[] = []
	const { fetch } = globalThis
	t.after(() => {
		globalThis.fetch = fetch
	})
	let left = () => {}
	globalThis.fetch = async (_url, init) => {
		requests.push(init?.method ?? 'GET')
		if (init?.method === 'PUT')
			return Response.json({ ok: true, device: device('new') })
		left()
		return Response.json({
			ok: true,
			publicKey: 'KEY',
			devices: [device('old')],
		})
	}
	await browser.remember({
		accountId: 'u1',
		endpoint: 'https://push.test/old',
	})
	const push = createPushState('u1', { browser })
	left = push.dispose
	await push.load()
	assert.ok(requests.includes('PUT'))
})

test('a browser removed while turning on recovers from a lost answer stays removed', async () => {
	const devices = [device('phone')]
	let reads = 0
	let answer = () => {}
	const push = createPushState('u1', {
		browser: fakeBrowser().browser,
		settle: async () => {},
		list: async () => {
			const seen = [...devices]
			// The read after the lost answer is slow.
			if (++reads === 2)
				await new Promise<void>((resolve) => (answer = resolve))
			return { publicKey: 'KEY', devices: seen }
		},
		register: async ({ endpoint }) => {
			devices.push(device('here', endpoint))
			throw new ApiError(503, 'unavailable')
		},
		remove: async () => {
			devices.shift()
			return { ok: true }
		},
	})
	await push.load()
	const turningOn = push.turnOn()
	await soon()
	push.askRemove(device('phone'))
	await push.confirmRemove()
	answer()
	assert.equal(await turningOn, true)
	await soon()
	assert.equal(get(push).here?.deviceId, 'here')
	assert.deepEqual(get(push).others, [])
})

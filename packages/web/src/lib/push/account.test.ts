import assert from 'node:assert/strict'
import { test } from 'node:test'
import { settlePush, signOutHere } from './account.ts'
import { device, fakeBrowser } from './testing.ts'

test('signing out sends this browser’s push address, then forgets it here', async () => {
	const fake = fakeBrowser({ holds: 'https://push.test/mine' })
	const sent: unknown[] = []
	await signOutHere({
		browser: fake.browser,
		signOut: async (_fetch, endpoint) => {
			sent.push(endpoint, fake.held())
			return { ok: true }
		},
	})
	assert.deepEqual(sent, ['https://push.test/mine', 'https://push.test/mine'])
	assert.equal(fake.held(), null)
})

test('a failed sign-out keeps the subscription, and its error is the caller’s', async () => {
	const fake = fakeBrowser({ holds: 'https://push.test/mine' })
	await assert.rejects(
		signOutHere({
			browser: fake.browser,
			signOut: () => Promise.reject(new Error('down')),
		}),
		/down/,
	)
	assert.equal(fake.held(), 'https://push.test/mine')
})

test('signing out works in a browser whose push fails or never answers', async () => {
	for (const current of [
		() => Promise.reject(new Error('no')),
		() => new Promise<never>(() => {}),
	]) {
		const { browser } = fakeBrowser()
		let signedOut = 0
		await signOutHere({
			browser: { ...browser, current },
			waitMs: 5,
			signOut: async (_fetch, endpoint) => {
				assert.equal(endpoint, null)
				signedOut++
				return { ok: true }
			},
		})
		assert.equal(signedOut, 1)
	}
})

test('an address that couldn’t be read in time is still forgotten here', async () => {
	const fake = fakeBrowser({ holds: 'https://push.test/mine' })
	await signOutHere({
		browser: { ...fake.browser, current: () => new Promise(() => {}) },
		waitMs: 5,
		signOut: async () => ({ ok: true }),
	})
	assert.equal(fake.held(), null)
})

test('signing out never waits for another tab’s push work', async () => {
	const { browser } = fakeBrowser({ holds: 'https://push.test/mine' })
	const answer = await signOutHere({
		browser: { ...browser, exclusive: () => new Promise(() => {}) },
		waitMs: 5,
		signOut: async () => ({ ok: true }),
	})
	assert.deepEqual(answer, { ok: true })
})

const mine = { accountId: 'u1', endpoint: 'https://push.test/mine' }

const settle = async (
	fake: ReturnType<typeof fakeBrowser>,
	devices = [device('mine')],
	publicKey: string | null = 'KEY',
	registering: () => void = () => {},
	removed: string[] = [],
	gone?: { deviceId: string; endpoint: string }[],
) => {
	const api: string[] = []
	await settlePush('u1', {
		browser: fake.browser,
		list: async () => {
			api.push('list')
			return { publicKey, devices, gone }
		},
		register: async ({ endpoint }) => {
			api.push(`register:${endpoint}`)
			registering()
			return device('mine', endpoint)
		},
		remove: async (deviceId) => removed.push(deviceId),
	})
	return api
}

test('a browser without a subscription asks the API nothing', async () => {
	assert.deepEqual(await settle(fakeBrowser()), [])
})

test('a subscription this account doesn’t have (another account’s, or removed elsewhere) is dropped', async () => {
	const fake = fakeBrowser({ holds: 'https://push.test/old' })
	assert.deepEqual(await settle(fake), ['list'])
	assert.equal(fake.held(), null)
})

test('this account’s subscription stays, and follows a new server key', async () => {
	const same = fakeBrowser({ holds: 'https://push.test/mine' })
	assert.deepEqual(await settle(same), ['list'])
	assert.equal(same.held(), 'https://push.test/mine')

	const rotated = fakeBrowser({
		holds: 'https://push.test/mine',
		subscribesTo: 'https://push.test/new',
	})
	assert.deepEqual(await settle(rotated), [
		'list',
		'register:https://push.test/new',
	])
})

test('a server without Push for now changes nothing', async () => {
	const fake = fakeBrowser({ holds: 'https://push.test/mine' })
	await settle(fake, [], null)
	assert.equal(fake.held(), 'https://push.test/mine')
})

test('an address the browser replaced is registered, not dropped', async () => {
	const fake = fakeBrowser({
		holds: 'https://push.test/replacement',
		remembers: mine,
	})
	assert.deepEqual(await settle(fake), [
		'list',
		'register:https://push.test/replacement',
	])
	assert.equal(fake.held(), 'https://push.test/replacement')
	assert.equal(fake.remembered()?.endpoint, 'https://push.test/replacement')
})

test('a failed registration after a new server key is tried again on the next start', async () => {
	const fake = fakeBrowser({
		holds: 'https://push.test/mine',
		remembers: mine,
		subscribesTo: 'https://push.test/new',
	})
	await settle(fake, undefined, 'KEY2', () => {
		throw new Error('503')
	})
	assert.equal(fake.held(), 'https://push.test/new')
	assert.deepEqual(await settle(fake, undefined, 'KEY2'), [
		'list',
		'register:https://push.test/new',
	])
})

test('a lost subscription comes back while the account still lists this browser', async () => {
	const lost = () =>
		fakeBrowser({
			permission: 'granted',
			remembers: mine,
			subscribesTo: 'https://push.test/again',
		})
	const listed = lost()
	assert.deepEqual(await settle(listed), [
		'list',
		'register:https://push.test/again',
	])
	// Removed in another browser's Settings, or no longer allowed: it stays off.
	const removed = lost()
	assert.deepEqual(await settle(removed, []), ['list'])
	assert.deepEqual([removed.held(), removed.remembered()], [null, null])
	const blocked = fakeBrowser({ permission: 'denied', remembers: mine })
	assert.deepEqual(await settle(blocked), [])
	assert.equal(blocked.held(), null)
})

test('a browser removed elsewhere, or left by another account, is dropped', async () => {
	const removed = fakeBrowser({
		holds: 'https://push.test/mine',
		remembers: mine,
	})
	await settle(removed, [])
	assert.equal(removed.held(), null)
	const other = fakeBrowser({
		holds: 'https://push.test/theirs',
		remembers: { accountId: 'u2', endpoint: 'https://push.test/before' },
	})
	assert.deepEqual(await settle(other), ['list'])
	assert.equal(other.held(), null)
})

test('a browser removed elsewhere stays off, also when its address was replaced', async () => {
	const fake = fakeBrowser({
		holds: 'https://push.test/replacement',
		remembers: mine,
	})
	assert.deepEqual(await settle(fake, []), ['list'])
	assert.equal(fake.held(), null)
})

test('a replaced address leaves the list, so this browser is listed once', async () => {
	const removed: string[] = []
	const devices = [device('mine'), device('phone')]
	await settle(
		fakeBrowser({ holds: 'https://push.test/new', remembers: mine }),
		devices,
		'KEY',
		undefined,
		removed,
	)
	// A new server key replaces the address as well, remembered or not.
	await settle(
		fakeBrowser({
			holds: 'https://push.test/mine',
			subscribesTo: 'https://push.test/new',
		}),
		devices,
		'KEY2',
		undefined,
		removed,
	)
	assert.deepEqual(removed, ['mine', 'mine'])
	await settle(
		fakeBrowser({ holds: 'https://push.test/mine', remembers: mine }),
		devices,
		'KEY',
		undefined,
		removed,
	)
	assert.equal(removed.length, 2)
})

const goneMine = [{ deviceId: 'mine', endpoint: mine.endpoint }]

test('a replaced address is registered also when the push service already gave up on the old one', async () => {
	for (const holds of ['https://push.test/new', undefined]) {
		const removed: string[] = []
		const fake = fakeBrowser({
			holds,
			permission: 'granted',
			remembers: mine,
			subscribesTo: 'https://push.test/new',
		})
		assert.deepEqual(
			await settle(fake, [], 'KEY', undefined, removed, goneMine),
			['list', 'register:https://push.test/new'],
		)
		assert.equal(fake.held(), 'https://push.test/new')
		assert.equal(fake.remembered()?.endpoint, 'https://push.test/new')
		assert.deepEqual(removed, ['mine'])
	}
})

test('an address the push service gave up on is given up here too, for a new one', async () => {
	const fake = fakeBrowser({ holds: mine.endpoint, remembers: mine })
	assert.deepEqual(
		await settle(fake, [], 'KEY', undefined, undefined, goneMine),
		['list', 'register:https://push.test/here'],
	)
	assert.deepEqual(fake.calls, ['unsubscribe', 'subscribe:KEY'])
	assert.equal(fake.remembered()?.endpoint, 'https://push.test/here')
	// Without a new address yet, the next start tries again.
	const offline = fakeBrowser({
		holds: mine.endpoint,
		remembers: mine,
		fails: true,
	})
	await settle(offline, [], 'KEY', undefined, undefined, goneMine)
	assert.deepEqual(offline.remembered(), mine)
})

test('a browser whose storage can’t be read stays, but gets nobody’s pushes meanwhile', async () => {
	const removed: string[] = []
	const fake = fakeBrowser({
		holds: 'https://push.test/unknown',
		remembers: mine,
		storageFails: true,
	})
	await settlePush('u1', {
		browser: fake.browser,
		list: async () => ({ publicKey: 'KEY', devices: [device('mine')] }),
		// It moves here from the account that had it, if any.
		register: async ({ endpoint }) => device('moved', endpoint),
		remove: async (deviceId) => removed.push(deviceId),
	})
	assert.equal(fake.held(), 'https://push.test/unknown')
	assert.deepEqual(removed, ['moved'])
	assert.deepEqual(fake.remembered(), mine)
})

test('with unreadable storage no other browser is pushed out, and none removed comes back', async () => {
	const settleUnread = async (listed: number, removing: () => void) => {
		const fake = fakeBrowser({
			holds: 'https://push.test/unknown',
			remembers: mine,
			storageFails: true,
		})
		const registered: string[] = []
		await settlePush('u1', {
			browser: fake.browser,
			list: async () => ({
				publicKey: 'KEY',
				devices: Array.from({ length: listed }, (_, i) => device(String(i))),
			}),
			register: async ({ endpoint }) => {
				registered.push(endpoint)
				return device('moved', endpoint)
			},
			remove: async () => removing(),
		})
		return { held: fake.held(), registered }
	}
	// One more would make the API drop the oldest.
	assert.deepEqual(await settleUnread(20, () => {}), {
		held: null,
		registered: [],
	})
	const failed = await settleUnread(1, () => {
		throw new Error('offline')
	})
	assert.equal(failed.held, null)
})

test('a lost subscription is not forgotten when storage fails for a moment', async () => {
	const fake = fakeBrowser({ permission: 'granted', remembers: mine })
	await settlePush('u1', {
		browser: {
			...fake.browser,
			recall: async () => ({ failed: true, remembered: null }),
		},
		list: async () => ({ publicKey: 'KEY', devices: [device('mine')] }),
	})
	assert.deepEqual(fake.remembered(), mine)
})

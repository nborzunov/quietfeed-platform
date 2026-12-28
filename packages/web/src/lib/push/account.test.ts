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

const settle = async (
	fake: ReturnType<typeof fakeBrowser>,
	devices = [device('mine')],
	publicKey: string | null = 'KEY',
) => {
	const api: string[] = []
	await settlePush({
		browser: fake.browser,
		list: async () => {
			api.push('list')
			return { publicKey, devices }
		},
		register: async ({ endpoint }) => {
			api.push(`register:${endpoint}`)
			return device('mine', endpoint)
		},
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

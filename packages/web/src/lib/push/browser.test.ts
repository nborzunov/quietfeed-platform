import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPushBrowser } from './browser.ts'

const key = (bytes: number[]) => Buffer.from(bytes).toString('base64url')

/** The parts of `window` the adapter reads, with one push subscription slot. */
function env(
	options: {
		userAgent?: string
		/** Cache Storage fails, as when the disk is full. */
		noStorage?: boolean
		/** The push service never answers. */
		silent?: boolean
		/** The first address is one Chromium marked as removed for good. */
		dead?: boolean
		standalone?: boolean
		touch?: number
		push?: boolean
	} = {},
) {
	const log: string[] = []
	let held: { endpoint: string; key: Uint8Array } | null = null
	let count = 0
	const subscription = () =>
		held && {
			endpoint: held.endpoint,
			options: { applicationServerKey: held.key.buffer },
			toJSON: () => ({
				endpoint: held!.endpoint,
				keys: { p256dh: 'p', auth: 'a' },
			}),
			unsubscribe: async () => {
				log.push('unsubscribe')
				held = null
				return true
			},
		}
	const registration = {
		pushManager: {
			getSubscription: async () => subscription(),
			subscribe: async (o: {
				userVisibleOnly: boolean
				applicationServerKey: Uint8Array
			}) => {
				assert.equal(o.userVisibleOnly, true)
				if (options.silent) return new Promise<never>(() => {})
				held = {
					endpoint:
						options.dead && count++ === 0
							? 'https://permanently-removed.invalid/fcm/send/x'
							: `https://push.test/${options.dead ? count : ++count}`,
					key: o.applicationServerKey,
				}
				log.push('subscribe')
				return subscription()
			},
		},
	}
	let registered = false
	const container = {
		getRegistration: async () => (registered ? registration : undefined),
		register: async (url: string) => {
			log.push(`register ${url}`)
			registered = true
			return registration
		},
		get ready() {
			return Promise.resolve(registration)
		},
	}
	const push = options.push ?? true
	const refuse = () => Promise.reject(new Error('storage'))
	const window = {
		caches: options.noStorage ? { open: refuse, delete: refuse } : undefined,
		navigator: {
			userAgent:
				options.userAgent ?? 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140',
			maxTouchPoints: options.touch ?? 0,
			standalone: options.standalone,
			...(push ? { serviceWorker: container } : {}),
		},
		...(push
			? { PushManager: class {}, Notification: { permission: 'granted' } }
			: {}),
	}
	return { log, browser: createPushBrowser(window as never, 'classic', 5, 5) }
}

test('nothing is registered until the browser subscribes', async () => {
	const { browser, log } = env()
	assert.equal(browser.support(), 'ready')
	assert.equal(await browser.current(), null)
	assert.deepEqual(log, [])
	const made = await browser.subscribe(key([4, 1, 2]))
	assert.deepEqual(made, {
		endpoint: 'https://push.test/1',
		keys: { p256dh: 'p', auth: 'a' },
	})
	assert.deepEqual(log, ['register /service-worker.js', 'subscribe'])
	assert.deepEqual(await browser.current(), made)
	await browser.unsubscribe()
	assert.equal(await browser.current(), null)
})

test('subscribing again keeps the subscription, unless the server’s key changed', async () => {
	const { browser, log } = env()
	await browser.subscribe(key([4, 1, 2]))
	assert.equal(
		(await browser.subscribe(key([4, 1, 2]))).endpoint,
		'https://push.test/1',
	)
	log.length = 0
	assert.equal(
		(await browser.subscribe(key([4, 9, 9]))).endpoint,
		'https://push.test/2',
	)
	assert.deepEqual(log, [
		'register /service-worker.js',
		'unsubscribe',
		'subscribe',
	])
})

test('an iPhone or iPad needs the Home Screen app first; other browsers just can’t', () => {
	const support = (userAgent: string, more = {}) =>
		env({ userAgent, push: false, ...more }).browser.support()
	assert.equal(
		support('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'),
		'install',
	)
	assert.equal(
		support('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', { touch: 5 }),
		'install',
	)
	assert.equal(
		support('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'),
		'unsupported',
	)
	assert.equal(
		support('Mozilla/5.0 (iPhone; CPU iPhone OS 15_0)', { standalone: true }),
		'unsupported',
	)
	assert.equal(createPushBrowser(undefined).support(), 'unsupported')
})

test('an address Chromium marked as permanently removed is replaced', async () => {
	const { browser } = env({ dead: true })
	const first = await browser.subscribe(key([4, 1, 2]))
	assert.match(first.endpoint, /\.invalid/)
	const next = await browser.subscribe(key([4, 1, 2]))
	assert.equal(next.endpoint, 'https://push.test/2')
})

test('a browser whose storage fails still ends its subscription', async () => {
	const { browser } = env({ noStorage: true })
	const { endpoint } = await browser.subscribe(key([4, 1, 2]))
	await browser.remember({ accountId: 'u1', endpoint })
	assert.equal(await browser.remembered(), null)
	await browser.unsubscribe()
	assert.equal(await browser.current(), null)
})

test('unreadable storage is told apart from nothing remembered', async () => {
	assert.deepEqual(await env().browser.recall(), {
		failed: false,
		remembered: null,
	})
	assert.deepEqual(await env({ noStorage: true }).browser.recall(), {
		failed: true,
		remembered: null,
	})
})

test('a push service that never answers doesn’t hold everything else up', async () => {
	await assert.rejects(env({ silent: true }).browser.subscribe(key([4, 1, 2])))
})

test('work that never ends gives way to the next', async () => {
	const { browser } = env()
	await assert.rejects(browser.exclusive(() => new Promise(() => {})))
	assert.equal(await browser.exclusive(async () => 'next'), 'next')
})

test('a subscription can end without unsubscribing for good', async () => {
	const { browser } = env()
	await browser.subscribe(key([4, 1, 2]))
	await browser.end()
	assert.equal(await browser.current(), null)
})

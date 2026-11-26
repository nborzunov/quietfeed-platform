import { test, expect, type Page } from '@playwright/test'
import { readerFixture, source } from './fixtures'

/*
 * What a reader sees when a request fails: calm catalog copy with a way
 * forward, never the API's own text or a framework error page.
 */

const sourceUrl = `/?source=${encodeURIComponent(source)}`

async function capture(page: Page, path: string) {
	await page.evaluate(() => document.fonts.ready)
	await page.screenshot({ path, animations: 'disabled' })
}

test(
	'an unreachable API shows one calm banner that retries',
	{ tag: '@visual' },
	async ({ page }, info) => {
		const options = { down: true }
		await readerFixture(page)
		await page.route('**/api/auth/me', (route) =>
			options.down
				? route.fulfill({ status: 502, body: 'Bad Gateway' })
				: route.fallback(),
		)
		await page.goto('/')
		const banner = page.locator('[data-connection="unreachable"]')
		await expect(banner.getByRole('status')).toHaveText(
			'Media Crawler can’t be reached right now. Your reading list will be back soon.',
		)
		await expect(page.getByText('Bad Gateway')).toHaveCount(0)
		await capture(page, info.outputPath('connection-unreachable.png'))

		options.down = false
		await banner.getByRole('button', { name: 'Try again' }).click()
		await expect(banner).toHaveCount(0)
		await expect(
			page.getByRole('navigation', { name: 'Main navigation' }),
		).toBeVisible()
	},
)

test(
	'offline readers are told so, and the app reconnects when back online',
	{ tag: '@visual' },
	async ({ page }, info) => {
		await page.addInitScript(() => {
			Object.defineProperty(navigator, 'onLine', {
				configurable: true,
				get: () => !(window as unknown as { __offline?: boolean }).__offline,
			})
			;(window as unknown as { __offline?: boolean }).__offline = true
		})
		const options = { offline: true }
		await readerFixture(page)
		await page.route('**/api/auth/me', (route) =>
			options.offline ? route.abort('internetdisconnected') : route.fallback(),
		)
		await page.goto('/')
		const banner = page.locator('[data-connection="offline"]')
		await expect(banner.getByRole('status')).toHaveText(
			'You’re offline. Your reader will reconnect when you’re back online.',
		)
		await capture(page, info.outputPath('connection-offline.png'))

		options.offline = false
		await page.evaluate(() => {
			;(window as unknown as { __offline?: boolean }).__offline = false
			window.dispatchEvent(new Event('online'))
		})
		await expect(banner).toHaveCount(0)
		await expect(
			page.getByRole('navigation', { name: 'Main navigation' }),
		).toBeVisible()
	},
)

test(
	'an ended session returns to Sign in with a clear note, not an error',
	{ tag: '@visual' },
	async ({ page }, info) => {
		const options = { signedOut: false }
		await readerFixture(page, options)
		await page.route('**/api/feed/items/read', (route) => {
			options.signedOut = true
			return route.fulfill({
				status: 401,
				json: { error: 'signed-out', message: 'Sign in required' },
			})
		})
		await page.goto(sourceUrl)
		await page
			.getByRole('region', { name: 'Posts' })
			.getByRole('button', {
				name: 'Post options: The quiet craft of maintaining software',
			})
			.click()
		await page.getByRole('menuitem', { name: 'Mark read', exact: true }).click()

		await expect(page).toHaveURL(/\/sign-in\?session=ended$/)
		await expect(page.getByRole('status')).toHaveText(
			'Your session has ended. Sign in again to keep reading.',
		)
		await expect(
			page.getByRole('textbox', { name: 'Email address' }),
		).toBeVisible()
		await expect(page.getByText('Sign in required')).toHaveCount(0)
		await capture(page, info.outputPath('session-ended.png'))
	},
)

test(
	'a rate-limited preview says how long to wait, inline',
	{ tag: '@visual' },
	async ({ page }, info) => {
		await readerFixture(page)
		await page.route('**/api/feed/preview', (route) =>
			route.fulfill({
				status: 429,
				headers: { 'retry-after': '120' },
				json: {
					error: 'rate-limited',
					message: 'Too many',
					retryAt: '2026-11-19T09:02:00.000Z',
				},
			}),
		)
		await page.goto('/?kind=all')
		const navigation = page.getByRole('navigation', {
			name: 'Main navigation',
		})
		await expect(navigation).toBeVisible()
		const more = navigation.getByRole('button', { name: 'More', exact: true })
		if (await more.isVisible()) {
			await more.click()
			await page
				.getByRole('menuitem', { name: 'Add a subscription', exact: true })
				.click()
		} else
			await navigation
				.getByRole('button', { name: 'Add a subscription' })
				.click()
		const dialog = page.getByRole('dialog')
		await dialog
			.getByRole('textbox', { name: 'Link to subscribe' })
			.fill('https://example.com/feed')
		await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
		await expect(dialog.getByRole('alert')).toHaveText(
			'You’ve done that many times in a short while. Try again in about 2 minutes.',
		)
		await capture(page, info.outputPath('rate-limited.png'))
	},
)

test(
	'a missing page explains itself and leads back to Subscriptions',
	{ tag: '@visual' },
	async ({ page }, info) => {
		await readerFixture(page)
		await page.goto('/no-such-page')
		await expect(
			page.getByRole('heading', { level: 1, name: 'Page not found' }),
		).toBeVisible()
		await expect(page.getByText('404')).toHaveCount(0)
		await capture(page, info.outputPath('page-not-found.png'))
		await page.getByRole('link', { name: 'Go to subscriptions' }).click()
		await expect(
			page.getByRole('navigation', { name: 'Main navigation' }),
		).toBeVisible()
	},
)

test('a missing Source shows the reason and a way to retry', async ({
	page,
}) => {
	await readerFixture(page)
	await page.route(
		(url) => url.pathname === '/api/feed/items',
		(route) =>
			route.fulfill({
				status: 400,
				json: {
					error: 'not-subscribed',
					message: 'You are not subscribed to this feed',
				},
			}),
	)
	await page.goto(sourceUrl)
	const posts = page.getByRole('region', { name: 'Posts' })
	await expect(posts.getByRole('status')).toHaveText(
		'You no longer follow this Source. Subscribe again to see its Posts.',
	)
	await expect(posts.getByRole('button', { name: 'Try again' })).toBeVisible()
	await expect(page.getByText('You are not subscribed')).toHaveCount(0)
})

test('a server fault while loading Subscriptions never shows its text', async ({
	page,
}) => {
	await readerFixture(page)
	await page.route(
		(url) => url.pathname === '/api/feed',
		(route) =>
			route.request().method() === 'GET'
				? route.fulfill({
						status: 500,
						json: {
							error: 'internal',
							message: 'relation "subscriptions" does not exist',
						},
					})
				: route.fallback(),
	)
	await page.goto('/')
	await expect(
		page.getByText('Something went wrong on our side. Try again in a moment.'),
	).toBeVisible()
	await expect(page.getByText('relation')).toHaveCount(0)
})

/** A database pool timeout on `/auth/me`, as the API answers it. */
const poolTimeout = {
	status: 500,
	json: {
		error: 'internal',
		message: 'timeout exceeded when trying to connect',
	},
}

test('a brief server fault while loading the account is retried, never signing out', async ({
	page,
}) => {
	await readerFixture(page)
	let failures = 1
	await page.route('**/api/auth/me', (route) =>
		failures-- > 0 ? route.fulfill(poolTimeout) : route.fallback(),
	)
	await page.goto('/')
	await expect(
		page.getByRole('navigation', { name: 'Main navigation' }),
	).toBeVisible()
	await expect(page.locator('[data-connection]')).toHaveCount(0)
	await expect(page.getByText('timeout exceeded')).toHaveCount(0)
})

test('a signed-in reader stays in the reader while the account read keeps failing', async ({
	page,
}) => {
	const options = { failItems: true }
	await readerFixture(page, options)
	await page.goto(sourceUrl)
	const posts = page.getByRole('region', { name: 'Posts' })
	await expect(posts.getByRole('status')).toBeVisible()

	// Every account read now fails, as during a database stall; Try again
	// reloads the whole page, account included.
	await page.route('**/api/auth/me', (route) => route.fulfill(poolTimeout))
	options.failItems = false
	await posts.getByRole('button', { name: 'Try again', exact: true }).click()
	await expect(posts.getByRole('link', { name: /^Open post:/ })).toHaveCount(3)
	await expect(
		page.getByRole('navigation', { name: 'Main navigation' }),
	).toBeVisible()
	await expect(page.locator('[data-connection]')).toHaveCount(0)
	await expect(page).not.toHaveURL(/sign-in/)
	await expect(page.getByText('timeout exceeded')).toHaveCount(0)
})

test(
	'when the account cannot be read at all, the reader waits calmly instead of showing the signed-out intro',
	{ tag: '@visual' },
	async ({ page }, info) => {
		const options = { down: true }
		await readerFixture(page)
		await page.route('**/api/auth/me', (route) =>
			options.down ? route.fulfill(poolTimeout) : route.fallback(),
		)
		await page.goto('/')
		const banner = page.locator('[data-connection="unavailable"]')
		await expect(banner.getByRole('status')).toHaveText(
			'Media Crawler is unavailable for a moment. Your reading list will be back soon.',
		)
		await expect(
			page.getByRole('heading', {
				level: 1,
				name: 'Your reader is on its way',
			}),
		).toBeVisible()
		await expect(page.getByRole('link', { name: 'Sign in' })).toHaveCount(0)
		await expect(page.getByText('timeout exceeded')).toHaveCount(0)
		await capture(page, info.outputPath('account-unavailable.png'))

		options.down = false
		await banner.getByRole('button', { name: 'Try again' }).click()
		await expect(banner).toHaveCount(0)
		await expect(
			page.getByRole('navigation', { name: 'Main navigation' }),
		).toBeVisible()
	},
)

test(
	'the reader on its way tries again by itself until the account answers',
	{ tag: '@visual' },
	async ({ page }, info) => {
		const options = { down: true }
		let reads = 0
		await readerFixture(page)
		await page.route('**/api/auth/me', (route) => {
			reads++
			return options.down ? route.fulfill(poolTimeout) : route.fallback()
		})
		await page.goto('/')
		await expect(
			page.getByRole('heading', {
				level: 1,
				name: 'Your reader is on its way',
			}),
		).toBeVisible()
		await expect(
			page.getByText(
				'We keep trying, and your Subscriptions open as soon as Media Crawler answers.',
			),
		).toBeVisible()
		await capture(page, info.outputPath('reader-on-its-way.png'))
		// Two reads (one retry) per account load; the first automatic retry comes after 2s.
		await expect.poll(() => reads, { timeout: 5000 }).toBeGreaterThan(2)
		options.down = false
		await expect(
			page.getByRole('navigation', { name: 'Main navigation' }),
		).toBeVisible({ timeout: 10000 })
		await expect(page.locator('[data-connection]')).toHaveCount(0)
	},
)

test(
	'Settings during an outage waits calmly instead of showing the signed-out tabs',
	{ tag: '@visual' },
	async ({ page }, info) => {
		await readerFixture(page)
		await page.route('**/api/auth/me', (route) => route.fulfill(poolTimeout))
		await page.goto('/settings')
		await expect(
			page.getByRole('heading', {
				level: 1,
				name: 'Your settings are on their way',
			}),
		).toBeVisible()
		await expect(page.locator('[data-connection="unavailable"]')).toBeVisible()
		await expect(page.getByRole('tab')).toHaveCount(0)
		await capture(page, info.outputPath('settings-outage.png'))
	},
)

test('an account read answered 403 is signed out; 429 and 404 wait without the signed-out intro', async ({
	page,
}) => {
	await readerFixture(page)
	let answer = {
		status: 403,
		json: { error: 'forbidden', message: 'x' },
		headers: {} as Record<string, string>,
	}
	await page.route('**/api/auth/me', (route) => route.fulfill(answer))
	await page.goto('/')
	await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()
	await expect(page.locator('[data-connection]')).toHaveCount(0)

	answer = {
		status: 429,
		json: { error: 'rate-limited', message: 'x' },
		headers: { 'retry-after': '60' },
	}
	await page.goto('/')
	await expect(
		page.locator('[data-connection="rate-limited"]').getByRole('status'),
	).toHaveText(
		'Media Crawler is busy right now. Your reader tries again in about 1 minute.',
	)
	await expect(page.getByRole('link', { name: 'Sign in' })).toHaveCount(0)

	answer = {
		status: 404,
		json: { error: 'not-found', message: 'x' },
		headers: {},
	}
	await page.goto('/')
	await expect(page.locator('[data-connection="refused"]')).toBeVisible()
	await expect(
		page.getByRole('heading', { level: 1, name: 'Your reader is on its way' }),
	).toBeVisible()
})

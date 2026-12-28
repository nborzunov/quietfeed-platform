import { expect, type Page, test } from './test'
import {
	apiRoutePath,
	isFixtureApiUrl,
	readerFixture,
	source,
} from './fixtures'
import { inOrder, m } from '../copy'

/*
 * Push needs a push service and the browser's permission dialog, which a test
 * has neither of. `stubPush` stands in for both. The service worker itself is
 * covered in `push-worker.spec.ts`.
 */
async function stubPush(
	page: Page,
	options: {
		permission?: NotificationPermission
		answer?: NotificationPermission
		/** An iPhone's browser: push only from the Home Screen. */
		iPhone?: boolean
	} = {},
) {
	await page.addInitScript((options) => {
		if (options.iPhone) {
			Reflect.deleteProperty(window, 'PushManager')
			Object.defineProperty(navigator, 'userAgent', {
				value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
			})
			return
		}
		const kept = sessionStorage.getItem('permission')
		let permission = (kept ?? options.permission ?? 'default') as string
		const asked = window as Window & { asked?: number }
		asked.asked = 0
		Object.defineProperty(Notification, 'permission', {
			get: () => permission,
		})
		Notification.requestPermission = async () => {
			asked.asked!++
			if (permission === 'default') permission = options.answer ?? 'granted'
			sessionStorage.setItem('permission', permission)
			return permission as NotificationPermission
		}
		const endpoint = 'https://push.example/this-browser'
		const held = () =>
			localStorage.getItem('push-key') === null
				? null
				: {
						endpoint,
						options: {
							applicationServerKey: Uint8Array.from(
								JSON.parse(localStorage.getItem('push-key')!) as number[],
							).buffer,
						},
						toJSON: () => ({
							endpoint,
							keys: { p256dh: 'p256dh', auth: 'auth' },
						}),
						unsubscribe: async () => {
							localStorage.removeItem('push-key')
							return true
						},
					}
		PushManager.prototype.getSubscription = async () => held() as never
		PushManager.prototype.subscribe = async (init) => {
			const key = init!.applicationServerKey as Uint8Array
			localStorage.setItem('push-key', JSON.stringify([...key]))
			return held() as never
		}
	}, options)
}

const asked = (page: Page) =>
	page.evaluate(() => (window as Window & { asked?: number }).asked)

const phone = {
	deviceId: 'phone',
	endpoint: 'https://push.example/phone',
	browser: 'Firefox',
	os: 'Android',
	createdAt: '2026-11-03T09:00:00.000Z',
}
const pushSwitch = (page: Page) =>
	page.getByRole('switch', { name: m.push.channel, exact: true })
const thisBrowser = (page: Page) =>
	page.getByRole('switch', { name: m.push.thisBrowser })
const save = (page: Page) =>
	page
		.locator('[data-save-bar]:visible')
		.getByRole('button', { name: m.saveBar.save })
const settings = '/settings?tab=notifications'

test('Push asks only when switched on, registers this browser and unmasks its choices', async ({
	page,
}, testInfo) => {
	const { server } = await readerFixture(page, { notifying: [source] })
	await stubPush(page)
	await page.goto(settings)
	const row = page.getByRole('switch', { name: m.notify.pushFor('Increment') })
	await expect(row).toBeDisabled()
	await expect(row).toHaveAttribute('aria-checked', 'false')
	await expect(thisBrowser(page)).toHaveCount(0)
	expect(await asked(page)).toBe(0)

	await pushSwitch(page).click()
	await expect(pushSwitch(page)).toHaveAttribute('aria-checked', 'true')
	await expect(thisBrowser(page)).toHaveAttribute('aria-checked', 'true')
	expect(await asked(page)).toBe(1)
	expect(server.pushDevices.map(({ endpoint }) => endpoint)).toEqual([
		'https://push.example/this-browser',
	])
	// Turning the channel on switches nothing else on.
	await expect(row).toBeEnabled()
	await expect(row).toHaveAttribute('aria-checked', 'false')
	await row.click()
	await page.getByRole('switch', { name: m.notify.digestToggle }).click()
	await page.getByRole('switch', { name: m.notify.digestPush }).click()
	await page.screenshot({
		path: testInfo.outputPath('push-on.png'),
		fullPage: true,
	})
	await save(page).click()
	await expect(save(page)).toBeDisabled()
	expect(server.settings.channels.push).toBe(true)
	expect(server.settings.digest.push).toBe(true)

	await page.reload()
	await expect(thisBrowser(page)).toHaveAttribute('aria-checked', 'true')
	await expect(row).toHaveAttribute('aria-checked', 'true')
	expect(await asked(page)).toBe(0)
	// Off for the account: choices are kept, and masked.
	await pushSwitch(page).click()
	await expect(row).toBeDisabled()
	await expect(row).toHaveAttribute('aria-checked', 'true')
	await expect(
		page.getByRole('link', { name: m.notify.turnOnPush }).first(),
	).toHaveAttribute('href', '#channels')
})

test('a blocked browser keeps Push off and says how to unblock it', async ({
	page,
}, testInfo) => {
	const { server } = await readerFixture(page)
	await stubPush(page, { answer: 'denied' })
	await page.goto(settings)
	await expect(page.getByText(m.push.blockedSteps)).toHaveCount(0)
	await pushSwitch(page).click()
	await expect(page.getByText(m.push.blocked)).toBeVisible()
	await expect(page.getByText(m.push.blockedSteps)).toBeVisible()
	await expect(pushSwitch(page)).toHaveAttribute('aria-checked', 'false')
	await expect(save(page)).toBeDisabled()
	expect(server.pushDevices).toEqual([])
	await page.screenshot({ path: testInfo.outputPath('push-blocked.png') })
	await page.reload()
	await expect(page.getByText(m.push.blockedSteps)).toBeVisible()
})

test('an iPhone’s browser is told to use the Home Screen app', async ({
	page,
}) => {
	await readerFixture(page)
	await stubPush(page, { iPhone: true })
	await page.goto(settings)
	await expect(page.getByText(m.push.install)).toBeVisible()
	await expect(pushSwitch(page)).toBeDisabled()
})

test('a server without push keys offers no Push anywhere', async ({ page }) => {
	const { server } = await readerFixture(page)
	server.settings.channels.push = null
	await stubPush(page)
	await page.goto(settings)
	await expect(
		page.getByRole('switch', { name: m.notify.emailChannel, exact: true }),
	).toBeVisible()
	await expect(pushSwitch(page)).toHaveCount(0)
	await expect(
		page.getByRole('switch', { name: m.notify.pushFor('Increment') }),
	).toHaveCount(0)
})

test('other browsers are listed by name and removed after a confirmation', async ({
	page,
}, testInfo) => {
	const { server } = await readerFixture(page)
	server.settings.channels.push = true
	server.pushDevices.push(phone)
	await stubPush(page)
	await page.goto(settings)
	const name = m.push.on('Firefox', 'Android')
	await expect(page.getByText(name)).toBeVisible()
	await page.screenshot({ path: testInfo.outputPath('push-browsers.png') })
	await expect(thisBrowser(page)).toHaveAttribute('aria-checked', 'false')
	await page.getByRole('button', { name: m.push.removeFor(name) }).click()
	const dialog = page.getByRole('dialog', { name: m.push.removeTitle(name) })
	await expect(dialog).toBeVisible()
	await page.screenshot({ path: testInfo.outputPath('push-remove.png') })
	await dialog.getByRole('button', { name: m.push.keepBrowser }).click()
	await expect(dialog).toHaveCount(0)
	expect(server.pushDevices).toHaveLength(1)
	await page.getByRole('button', { name: m.push.removeFor(name) }).click()
	await dialog.getByRole('button', { name: m.push.remove }).click()
	await expect(page.getByText(name)).toHaveCount(0)
	expect(server.pushDevices).toEqual([])
})

test('this browser turns off by itself, and signing out unregisters it', async ({
	page,
}) => {
	const { server } = await readerFixture(page)
	server.pushDevices.push(phone)
	await stubPush(page)
	await page.goto(settings)
	await pushSwitch(page).click()
	await expect(thisBrowser(page)).toHaveAttribute('aria-checked', 'true')
	await save(page).click()
	await expect(save(page)).toBeDisabled()
	await thisBrowser(page).click()
	await expect(thisBrowser(page)).toHaveAttribute('aria-checked', 'false')
	expect(server.pushDevices.map(({ deviceId }) => deviceId)).toEqual(['phone'])
	await thisBrowser(page).click()
	await expect(thisBrowser(page)).toHaveAttribute('aria-checked', 'true')
	expect(server.pushDevices).toHaveLength(2)

	const signOut = page.waitForRequest('**/api/auth/sign-out')
	await page.goto('/digests')
	await page
		.getByRole('button', { name: inOrder([m.accountMenu, m.more]) })
		.click()
	await page.getByRole('menuitem', { name: m.signOut }).click()
	expect((await signOut).postDataJSON()).toEqual({
		pushEndpoint: 'https://push.example/this-browser',
	})
	await expect
		.poll(() => page.evaluate(() => localStorage.getItem('push-key')))
		.toBeNull()
	expect(server.pushDevices.map(({ deviceId }) => deviceId)).toEqual(['phone'])
})

import { test, expect, type Page } from '@playwright/test'
import { readerFixture, source } from './fixtures'

const sourceUrl = `/?source=${encodeURIComponent(source)}`
const other = 'https://worksinprogress.co/feed'

const saveBar = (page: Page) => page.locator('[data-save-bar]:visible')
const save = (page: Page) =>
	saveBar(page).getByRole('button', { name: 'Save changes' })

test('General tab saves the time zone only on Save', async ({
	page,
}, testInfo) => {
	await readerFixture(page)
	await page.goto('/settings')
	const zone = page.getByLabel('Time zone', { exact: true })
	await expect(zone).toHaveValue('Europe/Berlin')
	await expect(save(page)).toBeDisabled()
	await zone.selectOption('Asia/Tokyo')
	await expect(saveBar(page)).toContainText('You have unsaved changes')
	await page.screenshot({
		path: testInfo.outputPath('settings-general-dirty.png'),
		fullPage: true,
	})
	const request = page.waitForRequest(
		(r) => r.url().endsWith('/settings/timezone') && r.method() === 'PUT',
	)
	await save(page).click()
	expect((await request).postDataJSON()).toEqual({ timezone: 'Asia/Tokyo' })
	await expect(saveBar(page)).toContainText('Changes saved')
	await expect(save(page)).toBeDisabled()
	await page.reload()
	await expect(page.getByLabel('Time zone', { exact: true })).toHaveValue(
		'Asia/Tokyo',
	)
})

test('email and in-app links open the Notifications tab', async ({ page }) => {
	await readerFixture(page)
	for (const href of [
		'/settings?tab=notifications',
		'/settings?tab=notifications#channels',
	]) {
		await page.goto(href)
		await expect(
			page.getByRole('tab', { name: 'Notifications' }),
		).toHaveAttribute('aria-selected', 'true')
		await expect(
			page.getByRole('heading', { level: 2, name: 'Email', exact: true }),
		).toBeVisible()
	}
})

test('Notifications tab lists Email, Digest and Subscriptions, with Turn off all last', async ({
	page,
}, testInfo) => {
	await readerFixture(page, { notifying: [source] })
	await page.goto('/settings?tab=notifications')
	await expect(
		page.getByRole('heading', {
			level: 2,
			name: /^(Email|Digest|Subscriptions|Turn off all Subscription notifications)$/,
		}),
	).toHaveText([
		'Email',
		'Digest',
		'Subscriptions',
		'Turn off all Subscription notifications',
	])
	await page.getByRole('switch', { name: 'Send me a Digest' }).click()
	await expect(page.getByLabel('How often')).toHaveValue('daily')
	await page.getByLabel('How often').selectOption('weekly')
	await expect(page.getByLabel('Day of the week')).toHaveValue('5')
	await expect(page.getByLabel('Time', { exact: true })).toHaveValue('12:00')
	const inApp = page.getByRole('switch', { name: 'In the app (always)' })
	await expect(inApp).toBeDisabled()
	await expect(inApp).toHaveAttribute('aria-checked', 'true')
	await expect(
		page.getByRole('link', { name: 'Digest history' }),
	).toHaveAttribute('href', '/digests')
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true)
	await page.screenshot({
		path: testInfo.outputPath('settings-notifications.png'),
		fullPage: true,
	})
	await page.getByPlaceholder('Search Subscriptions by title').fill('practical')
	await expect(
		page.getByRole('switch', { name: /^Notify me about new Posts from/ }),
	).toHaveCount(1)
})

test('Save sends every change, Discard puts them back, and a failed write stays unsaved', async ({
	page,
}, testInfo) => {
	await readerFixture(page, { notifying: [source] })
	await page.goto('/settings?tab=notifications')
	const writes: string[] = []
	page.on('request', (r) => {
		if (r.method() !== 'GET' && r.url().includes('/api/settings'))
			writes.push(`${r.method()} ${new URL(r.url()).pathname}`)
	})
	await expect(save(page)).toBeDisabled()
	await page.getByRole('switch', { name: 'Send me a Digest' }).click()
	await page
		.getByRole('switch', { name: 'Email me about new Posts from Increment' })
		.click()
	await saveBar(page).getByRole('button', { name: 'Discard' }).click()
	await expect(
		page.getByRole('switch', { name: 'Send me a Digest' }),
	).toHaveAttribute('aria-checked', 'false')
	await expect(
		page.getByRole('switch', {
			name: 'Email me about new Posts from Increment',
		}),
	).toHaveAttribute('aria-checked', 'true')
	await expect(save(page)).toBeDisabled()
	expect(writes).toEqual([])

	await page.route('**/api/settings/channels', (route) =>
		route.fulfill({
			status: 500,
			json: { error: 'internal', message: 'Email is unavailable.' },
		}),
	)
	await page.getByRole('switch', { name: 'Send me a Digest' }).click()
	await page.getByRole('switch', { name: 'Email me', exact: true }).click()
	await save(page).click()
	await expect(saveBar(page).getByRole('alert')).toHaveText(
		'Some changes weren’t saved. Something went wrong on our side. Try again in a moment.',
	)
	await page.screenshot({
		path: testInfo.outputPath('settings-save-failed.png'),
	})
	expect(writes.sort()).toEqual([
		'PATCH /api/settings/digest',
		'PUT /api/settings/channels',
	])
	await page.unroute('**/api/settings/channels')
	writes.length = 0
	await save(page).click()
	await expect(saveBar(page)).toContainText('Changes saved')
	expect(writes).toEqual(['PUT /api/settings/channels'])
})

test('when every write of a Save fails, the bar says so, with each reason once', async ({
	page,
}, testInfo) => {
	await readerFixture(page)
	await page.goto('/settings?tab=notifications')
	await page.route('**/api/settings/channels', (route) =>
		route.fulfill({
			status: 503,
			json: { error: 'unavailable', message: 'Email is unavailable.' },
		}),
	)
	await page.route('**/api/settings/digest', (route) =>
		route.fulfill({
			status: 400,
			json: { error: 'invalid-digest-settings', message: 'Bad time' },
		}),
	)
	await page.getByRole('switch', { name: 'Send me a Digest' }).click()
	await page.getByRole('switch', { name: 'Email me', exact: true }).click()
	await save(page).click()
	await expect(saveBar(page).getByRole('alert')).toHaveText(
		'Your changes weren’t saved. Choose a day and time for your Digest. Media Crawler is unavailable for a moment. Try again shortly.',
	)
	await saveBar(page).scrollIntoViewIfNeeded()
	await page.screenshot({
		path: testInfo.outputPath('settings-save-failed-all.png'),
	})
})

test('switching tabs keeps drafts without asking; leaving the page asks first', async ({
	page,
}, testInfo) => {
	await readerFixture(page)
	await page.goto('/settings?tab=notifications')
	await page.getByRole('switch', { name: 'Send me a Digest' }).click()
	await page.getByRole('tab', { name: 'General' }).click()
	const dialog = page.getByRole('dialog')
	await expect(page.getByRole('tab', { name: 'General' })).toHaveAttribute(
		'aria-selected',
		'true',
	)
	await expect(dialog).toHaveCount(0)
	await page.getByRole('tab', { name: 'Notifications' }).click()
	await expect(
		page.getByRole('switch', { name: 'Send me a Digest' }),
	).toHaveAttribute('aria-checked', 'true')
	await expect(saveBar(page)).toContainText('You have unsaved changes')

	await page.getByRole('link', { name: 'Back to subscriptions' }).click()
	await expect(dialog.getByRole('heading')).toHaveText(
		'Discard unsaved changes?',
	)
	await page.screenshot({ path: testInfo.outputPath('settings-leave.png') })
	await dialog.getByRole('button', { name: 'Keep editing' }).click()
	await expect(dialog).toBeHidden()
	await expect(
		page.getByRole('switch', { name: 'Send me a Digest' }),
	).toHaveAttribute('aria-checked', 'true')

	await page.getByRole('link', { name: 'Digest history' }).click()
	await expect(dialog.getByRole('heading')).toHaveText(
		'Discard unsaved changes?',
	)
	await dialog.getByRole('button', { name: 'Discard changes' }).click()
	await expect(page).toHaveURL(/\/digests$/)
})

test('Back with unsaved changes asks first, then goes back without breaking Forward', async ({
	page,
	isMobile,
}) => {
	await readerFixture(page)
	await page.goto('/')
	await page
		.getByRole('button', {
			name: isMobile ? 'More' : 'Account menu',
			exact: true,
		})
		.click()
	await page.getByRole('menuitem', { name: 'Settings', exact: true }).click()
	await expect(page).toHaveURL(/\/settings$/)
	await page.getByRole('tab', { name: 'Notifications' }).click()
	await page.getByRole('switch', { name: 'Send me a Digest' }).click()
	await expect(saveBar(page)).toContainText('You have unsaved changes')

	await page.goBack()
	const dialog = page.getByRole('dialog')
	await expect(dialog.getByRole('heading')).toHaveText(
		'Discard unsaved changes?',
	)
	await dialog.getByRole('button', { name: 'Discard changes' }).click()
	await expect(page).toHaveURL((url) => url.pathname === '/')

	// Leaving moved back through history instead of adding an entry.
	await page.goForward()
	await expect(page).toHaveURL(/\/settings$/)
})

test('global Email off disables every Email toggle and keeps saved values', async ({
	page,
}, testInfo) => {
	await readerFixture(page, { notifying: [source] })
	await page.goto('/settings?tab=notifications')
	await page.getByRole('switch', { name: 'Send me a Digest' }).click()
	await page.getByRole('switch', { name: 'Email me my Digest' }).click()
	const emails = page.getByRole('switch', { name: /^Email me (about|my)/ })
	await page.getByRole('switch', { name: 'Email me', exact: true }).click()
	for (const toggle of await emails.all()) await expect(toggle).toBeDisabled()
	await expect(
		page.getByRole('switch', {
			name: 'Email me about new Posts from Increment',
		}),
	).toHaveAttribute('aria-checked', 'true')
	await expect(
		page.getByRole('link', { name: 'Resume emails' }).first(),
	).toBeVisible()
	await page.screenshot({
		path: testInfo.outputPath('settings-notifications-masked.png'),
		fullPage: true,
	})
	await page.getByRole('switch', { name: 'Email me', exact: true }).click()
	for (const toggle of await emails.all()) await expect(toggle).toBeEnabled()
	await expect(
		page.getByRole('switch', {
			name: 'Email me about new Posts from Increment',
		}),
	).toHaveAttribute('aria-checked', 'true')
})

test('turning Notify on preselects Email, and turn-off-all confirms the count', async ({
	page,
}, testInfo) => {
	await readerFixture(page, { notifying: [source, other] })
	await page.goto('/settings?tab=notifications')
	const works = 'Works in Progress'
	const practical = page
		.getByRole('switch', { name: /^Notify me about new Posts from/ })
		.last()
	await practical.click()
	await expect(practical).toHaveAttribute('aria-checked', 'true')
	await expect(
		page.getByRole('switch', { name: /^Email me about new Posts from/ }).last(),
	).toHaveAttribute('aria-checked', 'true')
	await expect(
		page.getByRole('switch', {
			name: `Notify me about new Posts from ${works}`,
		}),
	).toHaveAttribute('aria-checked', 'true')
	// Turn off all applies at once, so it waits for unsaved changes.
	const turnOffAll = page.getByRole('button', { name: 'Turn off all' })
	await expect(turnOffAll).toBeDisabled()
	await expect(turnOffAll).toHaveAccessibleDescription(
		/Save or discard your changes first\.$/,
	)
	await turnOffAll.scrollIntoViewIfNeeded()
	await page.screenshot({
		path: testInfo.outputPath('turn-off-all-unsaved.png'),
	})
	await save(page).click()
	await expect(saveBar(page)).toContainText('Changes saved')
	await expect(
		page.getByText('Save or discard your changes first.'),
	).toHaveCount(0)
	// The count names saved Notify choices.
	await turnOffAll.click()
	const dialog = page.getByRole('dialog')
	await expect(dialog.getByRole('heading')).toHaveText(
		'Turn off notifications for 3 Subscriptions?',
	)
	await page.screenshot({ path: testInfo.outputPath('turn-off-all.png') })
	await dialog.getByRole('button', { name: 'Turn off all' }).click()
	await expect(dialog).toBeHidden()
	for (const toggle of await page
		.getByRole('switch', { name: /^Notify me about new Posts from/ })
		.all())
		await expect(toggle).toHaveAttribute('aria-checked', 'false')
})

test('the Source header bell opens the Notify popover, which applies at once', async ({
	page,
}, testInfo) => {
	await readerFixture(page)
	await page.goto(sourceUrl)
	await page
		.getByRole('button', { name: 'Notifications off for Increment' })
		.click()
	const popover = page.getByRole('dialog')
	const inApp = popover.getByRole('switch', { name: 'In the app (always)' })
	await expect(inApp).toBeDisabled()
	await expect(inApp).toHaveAttribute('aria-checked', 'true')
	await popover
		.getByRole('switch', { name: 'Notify me about new Posts' })
		.click()
	await expect(
		page.getByRole('button', { name: 'Notifications on for Increment' }),
	).toBeVisible()
	await expect(
		popover.getByRole('switch', { name: 'By email' }),
	).toHaveAttribute('aria-checked', 'true')
	await page.screenshot({ path: testInfo.outputPath('source-bell.png') })
})

test('the Source row menu opens the popover and the list shows a filled bell', async ({
	page,
}, testInfo) => {
	await readerFixture(page, { notifying: [other], emailOff: true })
	await page.goto('/?source=subscriptions')
	await expect(
		page.getByRole('link', { name: /Works in Progress.*Notifications on/ }),
	).toBeVisible()
	await page
		.getByRole('button', { name: 'Subscription actions for Increment' })
		.click()
	await page.getByRole('menuitem', { name: 'Notifications' }).click()
	const popover = page.getByRole('dialog')
	await expect(popover.getByRole('switch', { name: 'By email' })).toBeDisabled()
	await expect(
		popover.getByRole('link', { name: 'Resume emails' }),
	).toBeVisible()
	await page.screenshot({ path: testInfo.outputPath('row-menu-popover.png') })
})

test('Settings recovers after an outage with the account’s own settings and email', async ({
	page,
}) => {
	const options = { down: true }
	await readerFixture(page)
	await page.route('**/api/auth/me', (route) =>
		options.down
			? route.fulfill({
					status: 500,
					json: { error: 'internal', message: 'pool timeout' },
				})
			: route.fallback(),
	)
	await page.goto('/settings?tab=notifications')
	await expect(
		page.getByRole('heading', { name: 'Your settings are on their way' }),
	).toBeVisible()
	options.down = false
	await page
		.locator('[data-connection]')
		.getByRole('button', { name: 'Try again' })
		.click()
	await expect(
		page.getByRole('switch', { name: 'Send me a Digest' }),
	).toBeVisible()
	await page.getByRole('tab', { name: 'Account' }).click()
	await expect(page.getByText('reader@local.test')).toBeVisible()
})

test('when another tab signs in as someone else, Settings drops the old drafts and saves nothing', async ({
	page,
}) => {
	const options = { other: false }
	await readerFixture(page)
	await page.route('**/api/auth/me', (route) =>
		options.other
			? route.fulfill({ json: { id: 'other', email: 'other@local.test' } })
			: route.fallback(),
	)
	const writes: string[] = []
	page.on('request', (r) => {
		if (r.method() !== 'GET' && r.url().includes('/api/settings'))
			writes.push(r.url())
	})
	await page.goto('/settings?tab=notifications')
	await page.getByRole('switch', { name: 'Send me a Digest' }).click()
	await expect(saveBar(page)).toContainText('You have unsaved changes')

	options.other = true
	await page.evaluate(() => {
		const otherTab = new BroadcastChannel('media-crawler-account')
		otherTab.postMessage('changed')
		otherTab.close()
	})
	await page.getByRole('tab', { name: 'Account' }).click()
	await expect(page.getByText('other@local.test')).toBeVisible()
	await page.getByRole('tab', { name: 'Notifications' }).click()
	await expect(
		page.getByRole('switch', { name: 'Send me a Digest' }),
	).toHaveAttribute('aria-checked', 'false')
	await expect(saveBar(page)).not.toContainText('You have unsaved changes')
	expect(writes).toEqual([])
})

test('an ended session leaves Settings for Sign in without asking about drafts', async ({
	page,
}) => {
	await readerFixture(page)
	await page.goto('/settings?tab=notifications')
	await page.getByRole('switch', { name: 'Send me a Digest' }).click()
	await page.route('**/api/settings/digest', (route) =>
		route.fulfill({
			status: 401,
			json: { error: 'signed-out', message: 'Sign in required' },
		}),
	)
	await save(page).click()
	await expect(page).toHaveURL(/\/sign-in\?session=ended$/)
	await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('deleting the account leaves Settings for Sign in without asking about drafts', async ({
	page,
}) => {
	await readerFixture(page)
	await page.goto('/settings?tab=notifications')
	await page.getByRole('switch', { name: 'Send me a Digest' }).click()
	await page.getByRole('tab', { name: 'Account' }).click()
	await page
		.getByRole('button', { name: 'Delete account', exact: true })
		.click()
	const dialog = page.getByRole('dialog', { name: 'Delete your account?' })
	await dialog
		.getByLabel('Type reader@local.test to confirm')
		.fill('reader@local.test')
	await dialog.getByRole('button', { name: 'Delete permanently' }).click()
	await expect(page).toHaveURL(/\/sign-in$/)
	await expect(
		page.getByRole('heading', { name: 'Discard unsaved changes?' }),
	).toHaveCount(0)
})

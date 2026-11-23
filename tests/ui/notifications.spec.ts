import { test, expect } from '@playwright/test'
import { readerFixture, source } from './fixtures'

const sourceUrl = `/?source=${encodeURIComponent(source)}`
const other = 'https://worksinprogress.co/feed'

test('General tab offers the time zone', async ({ page }, testInfo) => {
	await readerFixture(page)
	await page.goto('/settings')
	const zone = page.getByLabel('Time zone', { exact: true })
	await expect(zone).toHaveValue('Europe/Berlin')
	await zone.selectOption('Asia/Tokyo')
	await expect(zone).toHaveValue('Asia/Tokyo')
	await page.screenshot({
		path: testInfo.outputPath('settings-general-tz.png'),
	})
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
			page.getByRole('heading', { level: 2, name: 'Channels' }),
		).toBeVisible()
	}
})

test('Notifications tab lists Channels, Digest and Subscriptions in order', async ({
	page,
}, testInfo) => {
	await readerFixture(page, { notifying: [source] })
	await page.goto('/settings?tab=notifications')
	await expect(
		page.getByRole('heading', {
			level: 2,
			name: /^(Channels|Digest|Subscriptions)$/,
		}),
	).toHaveText(['Channels', 'Digest', 'Subscriptions'])
	await page.getByRole('switch', { name: 'Send me a Digest' }).click()
	await expect(page.getByLabel('Frequency')).toHaveValue('daily')
	await page.getByLabel('Frequency').selectOption('weekly')
	await expect(page.getByLabel('Day of the week')).toHaveValue('5')
	await expect(page.getByLabel('Time', { exact: true })).toHaveValue('12:00')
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
	await expect(page.getByRole('switch', { name: /^Notify for/ })).toHaveCount(1)
})

test('global Email off disables every Email input and keeps saved values', async ({
	page,
}, testInfo) => {
	await readerFixture(page, { notifying: [source] })
	await page.goto('/settings?tab=notifications')
	await page.getByRole('switch', { name: 'Send me a Digest' }).click()
	await page.getByRole('checkbox', { name: 'Email', exact: true }).check()
	const emails = page.getByRole('checkbox', { name: /^Email/ })
	await page.getByRole('switch', { name: 'Email', exact: true }).click()
	for (const box of await emails.all()) await expect(box).toBeDisabled()
	await expect(
		page.getByRole('checkbox', { name: 'Email for Increment' }),
	).toBeChecked()
	await expect(
		page.getByRole('link', { name: 'Turn it on in Channels' }).first(),
	).toBeVisible()
	await page.screenshot({
		path: testInfo.outputPath('settings-notifications-masked.png'),
		fullPage: true,
	})
	await page.getByRole('switch', { name: 'Email', exact: true }).click()
	for (const box of await emails.all()) await expect(box).toBeEnabled()
	await expect(
		page.getByRole('checkbox', { name: 'Email for Increment' }),
	).toBeChecked()
})

test('turning Notify on preselects Email, and turn-off-all confirms the count', async ({
	page,
}, testInfo) => {
	await readerFixture(page, { notifying: [source] })
	await page.goto('/settings?tab=notifications')
	const works = 'Works in Progress'
	await page.getByRole('switch', { name: `Notify for ${works}` }).click()
	await expect(
		page.getByRole('checkbox', { name: `Email for ${works}` }),
	).toBeChecked()
	await page.getByRole('button', { name: 'Turn off all' }).click()
	const dialog = page.getByRole('dialog')
	await expect(dialog.getByRole('heading')).toHaveText(
		'Turn off Notify for 2 Subscriptions?',
	)
	await page.screenshot({ path: testInfo.outputPath('turn-off-all.png') })
	await dialog.getByRole('button', { name: 'Turn off all' }).click()
	await expect(dialog).toBeHidden()
	await expect(
		page.getByRole('switch', { name: /^Notify for/ }).first(),
	).toHaveAttribute('aria-checked', 'false')
})

test('the Source header bell opens the Notify popover', async ({
	page,
}, testInfo) => {
	await readerFixture(page)
	await page.goto(sourceUrl)
	await page
		.getByRole('button', { name: 'Notifications off for Increment' })
		.click()
	const popover = page.getByRole('dialog')
	await expect(popover.getByRole('checkbox', { name: 'In-app' })).toBeDisabled()
	await expect(popover.getByRole('checkbox', { name: 'In-app' })).toBeChecked()
	await popover
		.getByRole('switch', { name: 'Notify me about new Posts' })
		.click()
	await expect(
		page.getByRole('button', { name: 'Notifications on for Increment' }),
	).toBeVisible()
	await expect(popover.getByRole('checkbox', { name: 'Email' })).toBeChecked()
	await page.screenshot({ path: testInfo.outputPath('source-bell.png') })
})

test('the Source row menu opens the popover and the list shows a filled bell', async ({
	page,
}, testInfo) => {
	await readerFixture(page, { notifying: [other], emailOff: true })
	await page.goto('/')
	await expect(
		page.getByRole('link', { name: /Works in Progress.*Notifications on/ }),
	).toBeVisible()
	await page
		.getByRole('button', { name: 'Subscription actions for Increment' })
		.click()
	await page.getByRole('menuitem', { name: 'Notifications' }).click()
	const popover = page.getByRole('dialog')
	await expect(popover.getByRole('checkbox', { name: 'Email' })).toBeDisabled()
	await expect(
		popover.getByRole('link', { name: 'Turn it on in Channels' }),
	).toBeVisible()
	await page.screenshot({ path: testInfo.outputPath('row-menu-popover.png') })
})

import { test, expect, type Page, rawServerText } from './test'
import { readerFixture, source } from './fixtures'
import { ANY, inOrder, m, startsWith, whole } from '../copy'

const sourceUrl = `/?source=${encodeURIComponent(source)}`
const other = 'https://worksinprogress.co/feed'

const saveBar = (page: Page) => page.locator('[data-save-bar]:visible')
const save = (page: Page) =>
	saveBar(page).getByRole('button', { name: m.saveBar.save })

test('General tab saves the time zone only on Save', async ({
	page,
}, testInfo) => {
	await readerFixture(page)
	await page.goto('/settings')
	const zone = page.getByLabel(m.notify.timezone, { exact: true })
	await expect(zone).toHaveValue('Europe/Berlin')
	await expect(save(page)).toBeDisabled()
	await zone.selectOption('Asia/Tokyo')
	await expect(saveBar(page)).toContainText(m.saveBar.unsaved)
	await page.screenshot({
		path: testInfo.outputPath('settings-general-dirty.png'),
		fullPage: true,
	})
	const request = page.waitForRequest(
		(r) => r.url().endsWith('/settings/timezone') && r.method() === 'PUT',
	)
	await save(page).click()
	expect((await request).postDataJSON()).toEqual({ timezone: 'Asia/Tokyo' })
	await expect(saveBar(page)).toContainText(m.saveBar.saved)
	await expect(save(page)).toBeDisabled()
	await page.reload()
	await expect(page.getByLabel(m.notify.timezone, { exact: true })).toHaveValue(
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
		await expect(page.getByRole('tab', { name: m.notify.tab })).toHaveAttribute(
			'aria-selected',
			'true',
		)
		await expect(
			page.getByRole('heading', {
				level: 2,
				name: m.notify.channels,
				exact: true,
			}),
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
			name: whole([
				m.notify.channels,
				m.notify.digest,
				m.notify.subscriptions,
				m.notify.turnOffAll,
			]),
		}),
	).toHaveText([
		m.notify.channels,
		m.notify.digest,
		m.notify.subscriptions,
		m.notify.turnOffAll,
	])
	await page.getByRole('switch', { name: m.notify.digestToggle }).click()
	await expect(page.getByLabel(m.notify.frequency)).toHaveValue('daily')
	await page.getByLabel(m.notify.frequency).selectOption('weekly')
	await expect(page.getByLabel(m.notify.weekday)).toHaveValue('5')
	await expect(page.getByLabel(m.notify.time, { exact: true })).toHaveValue(
		'12:00',
	)
	const inApp = page.getByRole('switch', { name: m.notify.inAppAlways })
	await expect(inApp).toBeDisabled()
	await expect(inApp).toHaveAttribute('aria-checked', 'true')
	await expect(
		page.getByRole('link', { name: m.notify.digestHistory }),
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
	await page.getByPlaceholder(m.notify.searchSubscriptions).fill('practical')
	await expect(
		page.getByRole('switch', { name: startsWith(m.notify.notifyFor(ANY)) }),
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
	await page.getByRole('switch', { name: m.notify.digestToggle }).click()
	await page
		.getByRole('switch', { name: m.notify.emailFor('Increment') })
		.click()
	await saveBar(page).getByRole('button', { name: m.saveBar.discard }).click()
	await expect(
		page.getByRole('switch', { name: m.notify.digestToggle }),
	).toHaveAttribute('aria-checked', 'false')
	await expect(
		page.getByRole('switch', {
			name: m.notify.emailFor('Increment'),
		}),
	).toHaveAttribute('aria-checked', 'true')
	await expect(save(page)).toBeDisabled()
	expect(writes).toEqual([])

	await page.route('**/api/settings/channels', (route) =>
		route.fulfill(
			rawServerText({
				status: 500,
				json: { error: 'internal', message: 'Email is unavailable.' },
			}),
		),
	)
	await page.getByRole('switch', { name: m.notify.digestToggle }).click()
	await page
		.getByRole('switch', { name: m.notify.emailChannel, exact: true })
		.click()
	await save(page).click()
	await expect(saveBar(page).getByRole('alert')).toHaveText(
		m.saveBar.failedSome(m.errors.server),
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
	await expect(saveBar(page)).toContainText(m.saveBar.saved)
	expect(writes).toEqual(['PUT /api/settings/channels'])
})

test('when every write of a Save fails, the bar says so, with each reason once', async ({
	page,
}, testInfo) => {
	await readerFixture(page)
	await page.goto('/settings?tab=notifications')
	await page.route('**/api/settings/channels', (route) =>
		route.fulfill(
			rawServerText({
				status: 503,
				json: { error: 'unavailable', message: 'Email is unavailable.' },
			}),
		),
	)
	await page.route('**/api/settings/digest', (route) =>
		route.fulfill(
			rawServerText({
				status: 400,
				json: { error: 'invalid-digest-settings', message: 'Bad time' },
			}),
		),
	)
	await page.getByRole('switch', { name: m.notify.digestToggle }).click()
	await page
		.getByRole('switch', { name: m.notify.emailChannel, exact: true })
		.click()
	await save(page).click()
	await expect(saveBar(page).getByRole('alert')).toHaveText(
		m.saveBar.failedAll(
			`${m.errors.invalidDigestSettings} ${m.errors.unavailable}`,
		),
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
	await page.getByRole('switch', { name: m.notify.digestToggle }).click()
	await page.getByRole('tab', { name: m.general }).click()
	const dialog = page.getByRole('dialog')
	await expect(page.getByRole('tab', { name: m.general })).toHaveAttribute(
		'aria-selected',
		'true',
	)
	await expect(dialog).toHaveCount(0)
	await page.getByRole('tab', { name: m.notify.tab }).click()
	await expect(
		page.getByRole('switch', { name: m.notify.digestToggle }),
	).toHaveAttribute('aria-checked', 'true')
	await expect(saveBar(page)).toContainText(m.saveBar.unsaved)

	await page.getByRole('link', { name: m.backToSubscriptionList }).click()
	await expect(dialog.getByRole('heading')).toHaveText(m.saveBar.leaveTitle)
	await page.screenshot({ path: testInfo.outputPath('settings-leave.png') })
	await dialog.getByRole('button', { name: m.saveBar.keepEditing }).click()
	await expect(dialog).toBeHidden()
	await expect(
		page.getByRole('switch', { name: m.notify.digestToggle }),
	).toHaveAttribute('aria-checked', 'true')

	await page.getByRole('link', { name: m.notify.digestHistory }).click()
	await expect(dialog.getByRole('heading')).toHaveText(m.saveBar.leaveTitle)
	await dialog.getByRole('button', { name: m.saveBar.discardChanges }).click()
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
			name: isMobile ? m.more : m.accountMenu,
			exact: true,
		})
		.click()
	await page.getByRole('menuitem', { name: m.settings, exact: true }).click()
	await expect(page).toHaveURL(/\/settings$/)
	await page.getByRole('tab', { name: m.notify.tab }).click()
	await page.getByRole('switch', { name: m.notify.digestToggle }).click()
	await expect(saveBar(page)).toContainText(m.saveBar.unsaved)

	await page.goBack()
	const dialog = page.getByRole('dialog')
	await expect(dialog.getByRole('heading')).toHaveText(m.saveBar.leaveTitle)
	await dialog.getByRole('button', { name: m.saveBar.discardChanges }).click()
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
	await page.getByRole('switch', { name: m.notify.digestToggle }).click()
	await page.getByRole('switch', { name: m.notify.digestEmail }).click()
	const emails = page.getByRole('switch', {
		name: startsWith([m.notify.emailFor(ANY), m.notify.digestEmail]),
	})
	await page
		.getByRole('switch', { name: m.notify.emailChannel, exact: true })
		.click()
	for (const toggle of await emails.all()) await expect(toggle).toBeDisabled()
	await expect(
		page.getByRole('switch', {
			name: m.notify.emailFor('Increment'),
		}),
	).toHaveAttribute('aria-checked', 'true')
	await expect(
		page.getByRole('link', { name: m.notify.turnOnInChannels }).first(),
	).toBeVisible()
	await page.screenshot({
		path: testInfo.outputPath('settings-notifications-masked.png'),
		fullPage: true,
	})
	await page
		.getByRole('switch', { name: m.notify.emailChannel, exact: true })
		.click()
	for (const toggle of await emails.all()) await expect(toggle).toBeEnabled()
	await expect(
		page.getByRole('switch', {
			name: m.notify.emailFor('Increment'),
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
		.getByRole('switch', { name: startsWith(m.notify.notifyFor(ANY)) })
		.last()
	await practical.click()
	await expect(practical).toHaveAttribute('aria-checked', 'true')
	await expect(
		page
			.getByRole('switch', { name: startsWith(m.notify.emailFor(ANY)) })
			.last(),
	).toHaveAttribute('aria-checked', 'true')
	await expect(
		page.getByRole('switch', {
			name: m.notify.notifyFor(works),
		}),
	).toHaveAttribute('aria-checked', 'true')
	// Turn off all applies at once, so it waits for unsaved changes.
	const turnOffAll = page.getByRole('button', {
		name: m.notify.turnOffAllButton,
	})
	await expect(turnOffAll).toBeDisabled()
	await expect(turnOffAll).toHaveAccessibleDescription(
		inOrder(m.notify.turnOffAllUnsaved),
	)
	await turnOffAll.scrollIntoViewIfNeeded()
	await page.screenshot({
		path: testInfo.outputPath('turn-off-all-unsaved.png'),
	})
	await save(page).click()
	await expect(saveBar(page)).toContainText(m.saveBar.saved)
	await expect(page.getByText(m.notify.turnOffAllUnsaved)).toHaveCount(0)
	// The count names saved Notify choices.
	await turnOffAll.click()
	const dialog = page.getByRole('dialog')
	await expect(dialog.getByRole('heading')).toHaveText(
		m.notify.turnOffAllTitle(3),
	)
	await page.screenshot({ path: testInfo.outputPath('turn-off-all.png') })
	await dialog.getByRole('button', { name: m.notify.turnOffAllButton }).click()
	await expect(dialog).toBeHidden()
	for (const toggle of await page
		.getByRole('switch', { name: startsWith(m.notify.notifyFor(ANY)) })
		.all())
		await expect(toggle).toHaveAttribute('aria-checked', 'false')
})

test('the Source header bell opens the Notify popover, which applies at once', async ({
	page,
}, testInfo) => {
	await readerFixture(page)
	await page.goto(sourceUrl)
	await page
		.getByRole('button', { name: m.notify.bellOff('Increment') })
		.click()
	const popover = page.getByRole('dialog')
	const inApp = popover.getByRole('switch', { name: m.notify.inAppLocked })
	await expect(inApp).toBeDisabled()
	await expect(inApp).toHaveAttribute('aria-checked', 'true')
	await popover.getByRole('switch', { name: m.notify.notifyMe }).click()
	await expect(
		page.getByRole('button', { name: m.notify.bellOn('Increment') }),
	).toBeVisible()
	await expect(
		popover.getByRole('switch', { name: m.notify.emailMe }),
	).toHaveAttribute('aria-checked', 'true')
	await page.screenshot({ path: testInfo.outputPath('source-bell.png') })
})

test('the Source row menu opens the popover and the list shows a filled bell', async ({
	page,
}, testInfo) => {
	await readerFixture(page, { notifying: [other], emailOff: true })
	await page.goto('/?source=subscriptions')
	await expect(
		page.getByRole('link', {
			name: inOrder('Works in Progress', m.notify.notificationsOn),
		}),
	).toBeVisible()
	await page
		.getByRole('button', { name: m.subscriptionActionsFor('Increment') })
		.click()
	await page.getByRole('menuitem', { name: m.notify.notificationsMenu }).click()
	const popover = page.getByRole('dialog')
	await expect(
		popover.getByRole('switch', { name: m.notify.emailMe }),
	).toBeDisabled()
	await expect(
		popover.getByRole('link', { name: m.notify.turnOnInChannels }),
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
					json: { error: 'internal' },
				})
			: route.fallback(),
	)
	await page.goto('/settings?tab=notifications')
	await expect(
		page.getByRole('heading', { name: m.errors.settingsWaitingTitle }),
	).toBeVisible()
	options.down = false
	await page
		.locator('[data-connection]')
		.getByRole('button', { name: m.retry })
		.click()
	await expect(
		page.getByRole('switch', { name: m.notify.digestToggle }),
	).toBeVisible()
	await page.getByRole('tab', { name: m.account }).click()
	await expect(page.getByText('reader@local.test')).toBeVisible()
})

test('when another tab signs in as someone else, Settings drops the old drafts and saves nothing', async ({
	page,
}) => {
	const options = { other: false }
	await readerFixture(page)
	await page.route('**/api/auth/me', (route) =>
		options.other
			? route.fulfill({
					json: {
						id: 'other',
						email: 'other@local.test',
						searchEnabled: false,
						searchText: true,
					},
				})
			: route.fallback(),
	)
	const writes: string[] = []
	page.on('request', (r) => {
		if (r.method() !== 'GET' && r.url().includes('/api/settings'))
			writes.push(r.url())
	})
	await page.goto('/settings?tab=notifications')
	await page.getByRole('switch', { name: m.notify.digestToggle }).click()
	await expect(saveBar(page)).toContainText(m.saveBar.unsaved)

	options.other = true
	await page.evaluate(() => {
		const otherTab = new BroadcastChannel('media-crawler-account')
		otherTab.postMessage('changed')
		otherTab.close()
	})
	await page.getByRole('tab', { name: m.account }).click()
	await expect(page.getByText('other@local.test')).toBeVisible()
	await page.getByRole('tab', { name: m.notify.tab }).click()
	await expect(
		page.getByRole('switch', { name: m.notify.digestToggle }),
	).toHaveAttribute('aria-checked', 'false')
	await expect(saveBar(page)).not.toContainText(m.saveBar.unsaved)
	expect(writes).toEqual([])
})

test('an ended session leaves Settings for Sign in without asking about drafts', async ({
	page,
}) => {
	await readerFixture(page)
	await page.goto('/settings?tab=notifications')
	await page.getByRole('switch', { name: m.notify.digestToggle }).click()
	await page.route('**/api/settings/digest', (route) =>
		route.fulfill({
			status: 401,
			json: { error: 'signed-out' },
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
	await page.getByRole('switch', { name: m.notify.digestToggle }).click()
	await page.getByRole('tab', { name: m.account }).click()
	await page.getByRole('button', { name: m.deleteAccount, exact: true }).click()
	const dialog = page.getByRole('dialog', { name: m.deleteAccountQuestion })
	await dialog
		.getByLabel(m.typeEmailToConfirm('reader@local.test'))
		.fill('reader@local.test')
	await dialog.getByRole('button', { name: m.deletePermanently }).click()
	await expect(page).toHaveURL(/\/sign-in$/)
	await expect(
		page.getByRole('heading', { name: m.saveBar.leaveTitle }),
	).toHaveCount(0)
})

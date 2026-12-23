import { expect, test, type Page } from '@playwright/test'
import { readerFixture, source } from './fixtures'
import { ANY, m, startsWith } from '../copy'

/**
 * How the app answers a person's action (DESIGN.md → Forms, Confirming
 * writes, Toasts, Scroll position): toasts say what happened or failed,
 * closing a form by accident asks before dropping what was typed, and Back
 * returns a list to where it was scrolled.
 */

const sourceUrl = `/?source=${encodeURIComponent(source)}`
const toast = (page: Page, tone: 'success' | 'error') =>
	page.locator(`[data-toast="${tone}"]`)

async function openAddSubscription(page: Page) {
	const navigation = page.getByRole('navigation', { name: m.mainNavigation })
	await expect(navigation).toBeVisible()
	const more = navigation.getByRole('button', { name: m.more, exact: true })
	if (await more.isVisible()) {
		await more.click()
		await page
			.getByRole('menuitem', { name: m.addASubscription, exact: true })
			.click()
	} else
		await navigation.getByRole('button', { name: m.addASubscription }).click()
}

test('Unsubscribe confirms with a toast; a failed action says what failed until dismissed', async ({
	page,
}) => {
	await readerFixture(page)
	await page.goto(sourceUrl)
	await page
		.getByRole('region', { name: m.posts })
		.getByRole('button', { name: m.unsubscribeSource('Increment') })
		.click()
	await page.getByRole('menuitem', { name: m.unsubscribe, exact: true }).click()
	await page
		.getByRole('dialog')
		.getByRole('button', { name: m.unsubscribe })
		.click()
	await expect(toast(page, 'success')).toHaveText(
		m.toast.unsubscribed('Increment'),
	)
	await expect(page.locator('[data-toast-announcement="success"]')).toHaveText(
		m.toast.unsubscribed('Increment'),
	)

	await page.route('**/api/feed/items/collection', (route) =>
		route.fulfill({
			status: 503,
			json: { error: 'unavailable', message: 'Down' },
		}),
	)
	await page.goto('/?source=favorite')
	const options = page
		.getByRole('region', { name: m.posts })
		.getByRole('button', { name: startsWith(m.postOptions(ANY)) })
		.first()
	await options.click()
	await page.getByRole('menuitemcheckbox', { name: m.later }).click()
	await expect(toast(page, 'error')).toBeVisible()
	await expect(toast(page, 'error')).not.toHaveText('')
	await toast(page, 'error').getByRole('button', { name: m.dismiss }).click()
	await expect(toast(page, 'error')).toHaveCount(0)
})

test('closing Add a subscription with a link typed asks before dropping it', async ({
	page,
}) => {
	await readerFixture(page)
	await page.goto('/')
	await openAddSubscription(page)
	const dialog = page.getByRole('dialog', { name: m.addASubscription })
	const link = dialog.getByRole('textbox', { name: m.linkToSubscribe })
	await link.fill(source)
	await page.keyboard.press('Escape')
	const discard = page.getByRole('dialog', { name: m.saveBar.leaveTitle })
	await expect(discard).toBeVisible()
	await discard.getByRole('button', { name: m.saveBar.keepEditing }).click()
	await expect(discard).toHaveCount(0)
	await expect(link).toHaveValue(source)

	await dialog.getByRole('button', { name: m.close, exact: true }).click()
	await discard.getByRole('button', { name: m.saveBar.discardChanges }).click()
	await expect(page.getByRole('dialog')).toHaveCount(0)

	// Nothing typed: closing just closes.
	await openAddSubscription(page)
	await expect(link).toHaveValue('')
	await page.keyboard.press('Escape')
	await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('Back returns the Post list to where it was scrolled', async ({
	page,
}) => {
	await readerFixture(page, { extraPosts: 40 })
	await page.goto(sourceUrl)
	const list = page.locator('[data-scroll-viewport]')
	await expect(page.locator('[data-post-id]').nth(30)).toBeAttached()
	const scrolled = await list.evaluate((pane) => {
		pane.scrollTop = 1800
		return pane.scrollTop
	})
	const top = () => list.evaluate((pane) => Math.round(pane.scrollTop))
	await expect.poll(top).toBe(scrolled)

	// Another list in the reader, then Back.
	await page
		.getByRole('navigation', { name: m.mainNavigation })
		.getByRole('link', { name: m.later })
		.click()
	await expect(page).toHaveURL(/source=later/)
	await page.goBack()
	await expect.poll(top).toBe(scrolled)

	// Another page, then Back.
	await page.goto('/settings')
	await page.goBack()
	await expect.poll(top).toBe(scrolled)
})

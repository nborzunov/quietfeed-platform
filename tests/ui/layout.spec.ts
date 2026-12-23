import { expect, test, type Page } from '@playwright/test'
import { readerFixture } from './fixtures'
import { m, whole } from '../copy'

/**
 * Wide screens (owner choice B, PR #48 review): from 1440px the Post list and
 * the open Post sit side by side, next to the Subscriptions column; below
 * that, the Post replaces the list. DESIGN.md → Layout.
 */
const posts = (page: Page) => page.getByRole('region', { name: m.posts })
const list = (page: Page) =>
	posts(page).getByRole('heading', { name: m.newPosts })
const article = (page: Page) => page.locator('article h1')

test('from 1440px the list stays beside the open Post; below, the Post replaces it', async ({
	page,
	isMobile,
}) => {
	test.skip(isMobile, 'Phones show one pane')
	await page.setViewportSize({ width: 1440, height: 900 })
	await readerFixture(page)
	await page.goto('/')
	await expect(list(page)).toBeVisible()
	await expect(page.getByText(m.choosePostTitle)).toBeVisible()

	await page
		.getByRole('link', { name: /quiet craft of maintaining/ })
		.first()
		.click()
	await expect(article(page)).toBeVisible()
	await expect(list(page)).toBeVisible()
	await expect(page.getByText(m.choosePostTitle)).toHaveCount(0)
	// The reading pane keeps its actions as buttons, not an overflow menu.
	await expect(
		page
			.locator('article')
			.getByRole('button', { name: whole([m.markRead, m.markUnread]) }),
	).toBeVisible()

	await page.setViewportSize({ width: 1280, height: 800 })
	await expect(article(page)).toBeVisible()
	await expect(list(page)).toBeHidden()
})

test('an empty list takes the whole width, with no "Pick a Post" pane', async ({
	page,
	isMobile,
}) => {
	test.skip(isMobile, 'Phones show one pane')
	await page.setViewportSize({ width: 1920, height: 1000 })
	await readerFixture(page)
	await page.goto('/')
	await expect(list(page)).toBeVisible()
	await posts(page).getByPlaceholder(m.searchPosts).fill('nothing matches this')
	await expect(posts(page).locator('.empty-state')).toBeVisible()
	await expect(page.getByText(m.choosePostTitle)).toHaveCount(0)
	const box = (await posts(page).locator('.empty-state').boundingBox())!
	expect(box.width).toBeGreaterThan(900)
})

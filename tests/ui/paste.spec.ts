import { expect, test, type Page } from '@playwright/test'
import { paste } from './clipboard'
import { readerFixture, source } from './fixtures'

/**
 * Pasting works like typing (DESIGN.md → Forms): every field that takes text
 * accepts a pasted value, with the whitespace and wrapping a copy brings.
 */

test('a pasted sign-in code keeps its six digits and signs in', async ({
	page,
}) => {
	let verified = ''
	await page.route('**/api/auth/me', (route) =>
		route.fulfill({ status: 401, json: {} }),
	)
	await page.route('**/api/auth/sign-in/request', (route) =>
		route.fulfill({ json: { ok: true } }),
	)
	await page.route('**/api/auth/sign-in/verify', (route) => {
		verified = route.request().postDataJSON().code
		return route.fulfill({ status: 401, json: { error: 'invalid-code' } })
	})
	await page.goto('/sign-in')
	await page.getByRole('textbox', { name: 'Email address' }).click()
	await paste(page, ' reader@example.com ')
	await page.getByRole('button', { name: 'Send sign-in code' }).click()
	const code = page.getByRole('textbox', { name: 'Six-digit code' })
	await code.click()
	await paste(page, 'Your code: 482 913')
	await expect(code).toHaveValue('482913')
	await page.getByRole('button', { name: 'Sign in', exact: true }).click()
	await expect.poll(() => verified).toBe('482913')
})

async function openAddSubscription(page: Page) {
	const navigation = page.getByRole('navigation', { name: 'Main navigation' })
	await expect(navigation).toBeVisible()
	const more = navigation.getByRole('button', { name: 'More', exact: true })
	if (await more.isVisible()) {
		await more.click()
		await page
			.getByRole('menuitem', { name: 'Add a subscription', exact: true })
			.click()
	} else
		await navigation.getByRole('button', { name: 'Add a subscription' }).click()
}

test('a pasted link with surrounding space previews like a typed one', async ({
	page,
}) => {
	await readerFixture(page)
	let previewed = ''
	await page.route('**/api/feed/preview', (route) => {
		previewed = route.request().postDataJSON().rawRssLink
		return route.fulfill({
			json: {
				rssLink: source,
				feedTitle: 'Increment',
				kind: 'posts',
				posts: [],
			},
		})
	})
	await page.goto('/')
	await openAddSubscription(page)
	const dialog = page.getByRole('dialog')
	await expect(
		dialog.getByRole('textbox', { name: 'Link to subscribe' }),
	).toBeFocused()
	await paste(page, `  ${source}\n`)
	await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
	await expect(
		dialog.getByRole('heading', { name: 'Review subscription' }),
	).toBeVisible()
	expect(previewed).toBe(source)
})

test('pasted search text filters the list like typed text', async ({
	page,
}) => {
	await readerFixture(page)
	await page.goto(`/?source=${encodeURIComponent(source)}`)
	await expect(page.locator('[data-post-id]').first()).toBeVisible()
	await page.getByPlaceholder('Search posts').click()
	await paste(page, ' craft\n')
	await expect(page.locator('[data-post-id]')).toHaveCount(1)
	await expect(page.locator('[data-post-id]')).toContainText('The quiet craft')
})

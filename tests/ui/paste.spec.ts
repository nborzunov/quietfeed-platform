import { expect, test, type Page } from '@playwright/test'
import { paste } from './clipboard'
import { readerFixture, source } from './fixtures'
import { m } from '../copy'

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
	await page.getByRole('textbox', { name: m.emailAddress }).click()
	await paste(page, ' reader@example.com ')
	await page.getByRole('button', { name: m.sendSignInCode }).click()
	const code = page.getByRole('textbox', { name: m.sixDigitCode })
	await code.click()
	await paste(page, 'Your code: 482 913')
	await expect(code).toHaveValue('482913')
	await page.getByRole('button', { name: m.signIn, exact: true }).click()
	await expect.poll(() => verified).toBe('482913')
})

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
		dialog.getByRole('textbox', { name: m.linkToSubscribe }),
	).toBeFocused()
	await paste(page, `  ${source}\n`)
	// A pasted link is checked at once; the field stays, with the cursor in it.
	await expect(dialog.getByRole('heading', { name: /Increment/ })).toBeVisible()
	expect(previewed).toBe(source)
	const link = dialog.getByRole('textbox', { name: m.linkToSubscribe })
	await expect(link).toHaveValue(source)
	await expect(link).toBeFocused()
})

test('a link copied with a dot at the end is fixed, however often it is pasted', async ({
	page,
}) => {
	await readerFixture(page, { startEmpty: true })
	await page.goto('/')
	await openAddSubscription(page)
	const dialog = page.getByRole('dialog')
	const link = dialog.getByRole('textbox', { name: m.linkToSubscribe })
	await expect(link).toBeFocused()
	for (let time = 0; time < 2; time++) {
		await link.selectText()
		await paste(page, `${source}.`)
		await expect(link).toHaveValue(source)
		await expect(
			dialog.getByRole('heading', { name: /Increment/ }),
		).toBeVisible()
	}
})

test('a pasted link that leads nowhere stays quiet and editable until Continue', async ({
	page,
}, info) => {
	await readerFixture(page)
	let checks = 0
	await page.route('**/api/feed/preview', (route) => {
		checks++
		const link = route.request().postDataJSON().rawRssLink
		return link === source
			? route.fulfill({
					json: {
						rssLink: source,
						feedTitle: 'Increment',
						kind: 'posts',
						posts: [],
					},
				})
			: route.fulfill({
					status: 422,
					json: { error: 'not-a-feed', message: 'Not a feed.' },
				})
	})
	await page.goto('/')
	await openAddSubscription(page)
	const dialog = page.getByRole('dialog')
	const link = dialog.getByRole('textbox', { name: m.linkToSubscribe })
	await expect(link).toBeFocused()
	await paste(page, `${source}x`)
	await expect(dialog.getByRole('status')).toBeVisible()
	await expect(dialog.getByRole('alert')).toHaveCount(0)
	await expect(link).toBeFocused()
	await page.screenshot({ path: info.outputPath('add-quiet-note.png') })

	// Editing neither checks nor moves the cursor; the note goes away.
	await page.keyboard.press('Backspace')
	await page.keyboard.type('y')
	await expect(link).toHaveValue(`${source}y`)
	await expect(link).toBeFocused()
	await expect(dialog.getByRole('status')).toHaveCount(0)
	expect(checks).toBe(1)

	// Asking for it makes the same answer an error.
	await page.keyboard.press('Enter')
	await expect(dialog.getByRole('alert')).toBeVisible()
	await page.keyboard.press('Backspace')
	await page.keyboard.press('Enter')
	await expect(dialog.getByRole('heading', { name: /Increment/ })).toBeVisible()
	expect(checks).toBe(3)

	// Enter in the field leads to Subscribe and never subscribes by itself.
	await page.keyboard.press('Enter')
	await expect(
		dialog.getByRole('button', { name: m.subscribe, exact: true }),
	).toBeFocused()
})

test('Enter during the check of a pasted link asks for its answer', async ({
	page,
}) => {
	await readerFixture(page)
	let answer = () => {}
	const asked = new Promise<void>((resolve) => (answer = resolve))
	await page.route('**/api/feed/preview', async (route) => {
		await asked
		return route.fulfill({
			status: 422,
			json: { error: 'not-a-feed', message: 'Not a feed.' },
		})
	})
	await page.goto('/')
	await openAddSubscription(page)
	const dialog = page.getByRole('dialog')
	await expect(
		dialog.getByRole('textbox', { name: m.linkToSubscribe }),
	).toBeFocused()
	await paste(page, source)
	await expect(
		dialog.getByRole('button', { name: m.checkingLink }),
	).toBeVisible()
	await page.keyboard.press('Enter')
	answer()
	await expect(dialog.getByRole('alert')).toBeVisible()
})

test('a found Source is announced while the cursor stays in the field', async ({
	page,
}) => {
	await readerFixture(page, { startEmpty: true })
	await page.goto('/')
	await openAddSubscription(page)
	const dialog = page.getByRole('dialog')
	await expect(
		dialog.getByRole('textbox', { name: m.linkToSubscribe }),
	).toBeFocused()
	// The live region is there before its text, so screen readers read the change.
	const live = dialog.locator('[data-link-status]')
	await expect(live).toHaveAttribute('aria-live', 'polite')
	await expect(live).toHaveText('')
	await paste(page, source)
	await expect(live).toContainText(m.foundSource('Increment'))
})

test('pasted search text filters the list like typed text', async ({
	page,
}) => {
	await readerFixture(page)
	await page.goto(`/?source=${encodeURIComponent(source)}`)
	await expect(page.locator('[data-post-id]').first()).toBeVisible()
	await page.getByPlaceholder(m.searchPosts).click()
	await paste(page, ' craft\n')
	await expect(page.locator('[data-post-id]')).toHaveCount(1)
	await expect(page.locator('[data-post-id]')).toContainText('The quiet craft')
})

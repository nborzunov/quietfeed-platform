import { expect, test, type Page } from '@playwright/test'
import { quietSource, readerFixture, source } from './fixtures.ts'

const posts = (page: Page) => page.getByRole('region', { name: 'Posts' })
const cue = (page: Page) => page.locator('[data-first-post-cue]')
/** Desktop shows the steps beside the Subscriptions column, mobile inside it. */
const steps = (page: Page) =>
	page.getByRole('list', { name: 'How to get started' })

async function subscribe(page: Page, link: string) {
	const dialog = page.getByRole('dialog')
	await dialog.getByRole('textbox', { name: 'Link to subscribe' }).fill(link)
	await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
	await expect(
		dialog.getByRole('heading', { name: 'Review subscription' }),
	).toBeVisible()
	await dialog.getByRole('button', { name: 'Subscribe', exact: true }).click()
	await expect(dialog).toHaveCount(0)
}

/** The empty library's own Add action, not the rail's or the menu's. */
const addFirst = (page: Page) =>
	page
		.getByRole('complementary', { name: 'Subscriptions', exact: true })
		.locator('.empty-state')
		.getByRole('button', { name: 'Add a subscription' })

/** The mobile bar and the desktop rail both lead to New posts. */
const openNewPosts = (page: Page) =>
	page
		.getByRole('navigation', { name: 'Main navigation' })
		.getByRole('link', { name: /^Subscriptions/ })
		.click()

test(
	'a new reader goes from sign-in to their first Post',
	{ tag: '@visual' },
	async ({ page }, info) => {
		const options = { startEmpty: true, signedOut: true }
		await readerFixture(page, options)
		await page.route('**/api/auth/sign-in/verify', (route) => {
			options.signedOut = false
			return route.fulfill({
				json: { id: 'visual-review', email: 'reader@local.test' },
			})
		})
		await page.goto('/sign-in')
		await page
			.getByRole('textbox', { name: 'Email address' })
			.fill('reader@local.test')
		await page.getByRole('button', { name: 'Send sign-in code' }).click()
		await page.getByRole('textbox', { name: 'Six-digit code' }).fill('482913')
		await page.getByRole('button', { name: 'Sign in', exact: true }).click()

		await expect(steps(page)).toBeVisible()
		await expect(steps(page).getByRole('listitem')).toHaveCount(3)
		await expect(addFirst(page)).toBeInViewport({ ratio: 1 })
		await expect(page.getByRole('dialog')).toHaveCount(0)
		await page.screenshot({ path: info.outputPath('first-run-welcome.png') })

		await addFirst(page).click()
		await subscribe(page, source)
		await expect(
			posts(page).getByRole('heading', { name: /Increment/ }),
		).toBeVisible()
		await expect(posts(page).locator('[data-post-id]')).toHaveCount(3)
		await expect(cue(page)).toContainText('Choose a Post to start')
		await expect(cue(page)).toContainText('start read')
		await expect(cue(page)).toContainText('New posts')
		await page.screenshot({ path: info.outputPath('first-run-choose.png') })

		await page
			.getByRole('link', { name: 'Open post: Building tools that last' })
			.click()
		await expect(page.locator('article')).toBeVisible()
		await page.getByRole('link', { name: 'Back to posts', exact: true }).click()
		await expect(posts(page).locator('[data-post-id]').first()).toBeVisible()
		await expect(cue(page)).toHaveCount(0)
		await page.reload()
		await expect(posts(page).locator('[data-post-id]').first()).toBeVisible()
		await expect(cue(page)).toHaveCount(0)
	},
)

test(
	'a reader who leaves before opening a Post continues from their Subscription',
	{ tag: '@visual' },
	async ({ page }, info) => {
		await readerFixture(page, { startEmpty: true })
		await page.goto('/')
		await addFirst(page).click()
		await subscribe(page, source)
		await expect(cue(page)).toBeVisible()

		await page.goto('/?source=favorite')
		await expect(
			posts(page).getByRole('heading', { name: 'No Favorites yet' }),
		).toBeVisible()
		await expect(cue(page)).toHaveCount(0)
		await openNewPosts(page)
		await expect(
			posts(page).getByText(/Posts already in your Subscriptions start read/),
		).toBeVisible()
		await page.screenshot({ path: info.outputPath('first-run-new-posts.png') })
		await posts(page).getByRole('link', { name: 'Open Increment' }).click()
		await expect(cue(page)).toBeVisible()

		// Once a Post was opened, an empty New posts is the usual one.
		await page
			.getByRole('link', { name: 'Open post: Building tools that last' })
			.click()
		await expect(page.locator('article')).toBeVisible()
		await page.goto('/')
		await expect(
			posts(page).getByText('New Posts from your Subscriptions show up here.'),
		).toBeVisible()
		await expect(
			posts(page).getByRole('link', { name: 'Open Increment' }),
		).toHaveCount(0)
	},
)

test(
	'a first Source without Posts explains what comes next and offers another',
	{ tag: '@visual' },
	async ({ page }, info) => {
		await readerFixture(page, { startEmpty: true })
		await page.goto('/')
		await addFirst(page).click()
		await subscribe(page, quietSource)
		await expect(
			posts(page).getByRole('heading', { name: 'No posts yet' }),
		).toBeVisible()
		await expect(
			posts(page).getByText('New Posts show up here when this Source', {
				exact: false,
			}),
		).toBeVisible()
		await expect(cue(page)).toHaveCount(0)
		await page.screenshot({ path: info.outputPath('first-run-no-posts.png') })
		await posts(page)
			.getByRole('button', { name: 'Add another Source' })
			.click()
		await subscribe(page, source)
		await expect(cue(page)).toBeVisible()
		// New posts leads to the Source that has something to open.
		await openNewPosts(page)
		await expect(
			posts(page).getByRole('link', { name: 'Open Increment' }),
		).toBeVisible()
	},
)

test('a reader with a library sees no first-run guidance', async ({ page }) => {
	const options = { emptyFeeds: false }
	await readerFixture(page, options)
	await page.goto(`/?source=${encodeURIComponent(source)}`)
	await expect(posts(page).locator('[data-post-id]')).toHaveCount(3)
	await expect(cue(page)).toHaveCount(0)
	await page
		.getByRole('link', { name: 'Open post: Building tools that last' })
		.click()
	await expect(page.locator('article')).toBeVisible()
	// Removing every Subscription later doesn't bring the first run back.
	options.emptyFeeds = true
	await page.goto('/')
	await expect(addFirst(page)).toBeVisible()
	await expect(steps(page)).toHaveCount(0)
})

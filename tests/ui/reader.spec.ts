import { test, expect } from '@playwright/test'
import { readerFixture, source } from './fixtures'

const sourceUrl = `/?source=${encodeURIComponent(source)}`

test.beforeEach(async ({ page }) => {
	await readerFixture(page)
})

test('navigation order and keyboard post actions preserve independent marks', async ({
	page,
}) => {
	await page.goto(sourceUrl)
	const navigation = page.getByRole('navigation', { name: 'Main navigation' })
	await expect(navigation.getByRole('link')).toHaveText([
		'Subscriptions',
		'Favorites',
		'Later',
	])
	const region = page.getByRole('region', { name: 'Posts' })
	const first = region.getByRole('button', {
		name: 'Post options: The quiet craft of maintaining software',
	})
	await first.focus()
	await page.keyboard.press('Enter')
	await expect(
		page.getByRole('menuitemcheckbox', { name: 'Remove from Later' }),
	).toBeChecked()
	await page
		.getByRole('menuitemcheckbox', { name: 'Remove from Later' })
		.click()
	await first.click()
	await expect(
		page.getByRole('menuitemcheckbox', { name: 'Save for Later' }),
	).not.toBeChecked()
	await expect(
		page.getByRole('menuitemcheckbox', { name: 'Remove from Favorites' }),
	).toBeChecked()
	await page.getByRole('menuitem', { name: 'Mark read', exact: true }).click()
	await region
		.getByRole('link', {
			name: 'Open post: The quiet craft of maintaining software',
		})
		.click()
	await expect(
		page.getByRole('button', { name: 'Favorited', exact: true }),
	).toHaveAttribute('aria-pressed', 'true')
	const later = page.getByRole('button', { name: 'Later', exact: true })
	const inactiveIcon = await later.locator('svg').innerHTML()
	await later.click()
	const saved = page.getByRole('button', {
		name: 'Saved for Later',
		exact: true,
	})
	await expect(saved).toHaveAttribute('aria-pressed', 'true')
	expect(await saved.locator('svg').innerHTML()).not.toBe(inactiveIcon)
	await expect(
		page.getByRole('button', { name: 'Mark unread', exact: true }),
	).toBeVisible()
})

test('collection filters, sorting and empty results stay inside the Posts region', async ({
	page,
}) => {
	await page.goto('/?source=later')
	const region = page.getByRole('region', { name: 'Posts' })
	await expect(
		region.getByRole('link', { name: /^Open post:/ }).first(),
	).toHaveAttribute('aria-label', 'Open post: A conversation about making')
	await region.getByRole('button', { name: 'Sort posts' }).click()
	await page
		.getByRole('menuitemradio', { name: 'Newest added', exact: true })
		.click()
	await expect(
		region.getByRole('link', { name: /^Open post:/ }).first(),
	).toHaveAttribute(
		'aria-label',
		'Open post: The patient work of building a city',
	)
	await region.getByRole('button', { name: 'Filter posts' }).click()
	await page
		.getByRole('combobox', { name: 'Kind', exact: true })
		.selectOption('video')
	await page.getByRole('button', { name: 'Close filters' }).click()
	await expect(region.getByRole('link', { name: /^Open post:/ })).toHaveCount(1)
	await region
		.getByRole('searchbox', { name: 'Search post titles' })
		.fill('No matching title')
	await expect(
		region.getByText('No posts match this view.', { exact: false }),
	).toBeVisible()
	await expect(region.getByRole('link', { name: /^Open post:/ })).toHaveCount(0)
})

test('subscription unread filter composes with search', async ({ page }) => {
	await page.goto('/')
	const subscriptions = page.getByRole('complementary', {
		name: 'Subscriptions',
		exact: true,
	})
	await subscriptions.getByRole('button', { name: 'Filter sources' }).click()
	await page.getByRole('switch', { name: 'Unread only' }).click()
	await page.getByRole('button', { name: 'Close filters' }).click()
	await expect(subscriptions.getByRole('link', { name: /^Open / })).toHaveCount(
		3,
	)
	await subscriptions
		.getByRole('searchbox', { name: 'Search source titles' })
		.fill('Increment')
	await expect(subscriptions.getByRole('link', { name: /^Open / })).toHaveCount(
		1,
	)
})

test('review screenshots', async ({ page }, info) => {
	for (const [name, url] of [
		['subscriptions', '/'],
		['source', sourceUrl],
		['favorites', '/?source=favorite'],
		['later', '/?source=later'],
		['post', `${sourceUrl}&post=craft`],
	]) {
		await page.goto(url)
		await expect(
			page.getByRole('navigation', { name: 'Main navigation' }),
		).toBeVisible()
		if (name !== 'subscriptions')
			await expect(
				page
					.getByRole('region', { name: 'Posts' })
					.getByRole('heading', { level: 1 }),
			).toBeVisible()
		await page.evaluate(() => document.fonts.ready)
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true)
		await page.screenshot({
			path: info.outputPath(`${name}.png`),
			animations: 'disabled',
		})
	}
})

test('load errors are visible in the Posts region', async ({ page }) => {
	await readerFixture(page, { failItems: true })
	await page.goto(sourceUrl)
	await expect(
		page.getByRole('region', { name: 'Posts' }).getByRole('status'),
	).toContainText('Could not load posts')
})

import { expect, test, type Page } from './test'
import { paste } from './clipboard'
import { readerFixture, source } from './fixtures'
import { inOrder, m } from '../copy'

/** Feed discovery: Add a subscription with a site's ordinary address. */

const homepage = 'https://increment.com'
const comments = 'https://increment.com/comments/feed'

async function openAdd(page: Page) {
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
	const dialog = page.getByRole('dialog')
	await expect(
		dialog.getByRole('textbox', { name: m.linkToSubscribe }),
	).toBeFocused()
	return dialog
}

const previewOf = (rssLink: string, feedTitle: string) => ({
	ok: true,
	rssLink,
	feedTitle,
	kind: 'posts',
	posts: [],
})

test('a homepage with one feed shows it straight away; one without says so', async ({
	page,
}) => {
	await readerFixture(page)
	await page.route('**/api/feed/preview', (route) =>
		route.request().postDataJSON().rawRssLink === homepage
			? route.fulfill({ json: previewOf(source, 'Increment') })
			: route.fulfill({ status: 422, json: { error: 'no-feed-found' } }),
	)
	await page.goto('/')
	const dialog = await openAdd(page)
	await paste(page, homepage)
	await expect(
		dialog.getByRole('heading', { name: inOrder(m.posts, 'Increment') }),
	).toBeVisible()
	const field = dialog.getByRole('textbox', { name: m.linkToSubscribe })
	await field.fill('https://plain.example')
	await dialog.getByRole('button', { name: m.continue, exact: true }).click()
	await expect(dialog.getByRole('alert')).toHaveText(m.errors.noFeedFound)
})

test(
	'a page with several feeds lets the reader pick one, then change their mind',
	{ tag: '@visual' },
	async ({ page }, info) => {
		await readerFixture(page)
		await page.route('**/api/feed/preview', (route) => {
			const link = route.request().postDataJSON().rawRssLink
			return route.fulfill({
				json:
					link === homepage
						? {
								ok: true,
								choices: [
									{ title: 'Articles', link: source },
									{ title: 'Comments', link: comments },
									{ title: '', link: 'https://increment.com/podcast.xml' },
								],
							}
						: previewOf(link, link === comments ? 'Comments' : 'Increment'),
			})
		})
		let followed = ''
		await page.route('**/api/feed', (route) => {
			followed = route.request().postDataJSON().rawRssLink
			return route.fulfill({ json: { ok: true, rssLink: source } })
		})
		await page.goto('/')
		const dialog = await openAdd(page)
		await paste(page, homepage)
		const choices = dialog.getByRole('region', { name: m.pickAFeed })
		await expect(choices.getByRole('button')).toHaveCount(3)
		await expect(
			choices.getByRole('button', { name: 'increment.com/podcast.xml' }),
		).toBeVisible()
		await expect(
			dialog.getByRole('button', { name: m.subscribe, exact: true }),
		).toHaveCount(0)
		await choices.getByRole('button', { name: /^Comments/ }).click()
		await expect(
			dialog.getByRole('heading', { name: inOrder(m.posts, 'Comments') }),
		).toBeVisible()
		await page.screenshot({ path: info.outputPath('feed-choices.png') })
		const articles = choices.getByRole('button', { name: /^Articles/ })
		await articles.click()
		await expect(articles).toHaveAttribute('aria-pressed', 'true')
		await expect(
			dialog.getByRole('heading', { name: inOrder(m.posts, 'Increment') }),
		).toBeVisible()
		await dialog.getByRole('button', { name: m.subscribe, exact: true }).click()
		await expect(dialog).toHaveCount(0)
		expect(followed).toBe(source)
	},
)

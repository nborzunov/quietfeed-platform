import { test, expect, type Page } from '@playwright/test'
import { readerFixture, source } from './fixtures'

const sourceUrl = `/?source=${encodeURIComponent(source)}`
const isMobile = (page: Page) => (page.viewportSize()?.width ?? 0) < 768

const posts = (page: Page) => page.getByRole('region', { name: 'Posts' })
const rows = (page: Page) =>
	posts(page).getByRole('link', { name: /^Open post:/ })
const toast = (page: Page) => page.locator('[data-undo-toast]')
const row = (page: Page, title: string) =>
	posts(page).getByRole('link', { name: `Open post: ${title}`, exact: true })
const unreadDot = (page: Page, title: string) =>
	posts(page)
		.locator('li', {
			has: page.getByRole('link', {
				name: `Open post: ${title}`,
				exact: true,
			}),
		})
		.locator('[data-unread-dot]')
/** Back from the open Post to its list, once the list shows again. */
async function backToList(page: Page, how: 'link' | 'escape' = 'link') {
	if (how === 'escape') await page.keyboard.press('Escape')
	else
		await page
			.locator('article')
			.getByRole('link', { name: 'Back to posts' })
			.click()
	await expect(page.locator('article')).toHaveCount(0)
	await expect(rows(page).first()).toBeVisible()
}

/** Requests the reader sent, as `METHOD /path` (without `/api`). */
function trackRequests(page: Page) {
	const sent: string[] = []
	page.on('request', (request) => {
		const url = new URL(request.url())
		if (url.pathname.startsWith('/api/'))
			sent.push(`${request.method()} ${url.pathname.slice(4)}`)
	})
	return sent
}

test('New posts is the default list of unread Posts, filtered by Kind, search and sort', async ({
	page,
}) => {
	await readerFixture(page)
	await page.goto('/')
	await expect(
		posts(page).getByRole('heading', { name: 'New posts', level: 1 }),
	).toBeVisible()
	await expect(posts(page).getByText('4 unread Posts')).toBeVisible()
	await expect(rows(page)).toHaveCount(4)
	await expect(rows(page).first()).toHaveAccessibleName(
		'Open post: The quiet craft of maintaining software',
	)
	// Rows name their Source, as in collections.
	await expect(
		posts(page).getByText('Works in Progress', { exact: true }),
	).toBeVisible()

	await posts(page).getByRole('button', { name: 'Sort posts' }).click()
	await page.getByRole('menuitemradio', { name: 'Oldest posts' }).click()
	await expect(rows(page).first()).toHaveAccessibleName(
		'Open post: Making room for the long view',
	)

	await posts(page)
		.getByRole('searchbox', { name: 'Search post titles' })
		.fill('bridge')
	await expect(rows(page)).toHaveCount(1)
	await expect(posts(page).getByText('1 of 4 unread Posts')).toBeVisible()
	await posts(page)
		.getByRole('searchbox', { name: 'Search post titles' })
		.fill('')
	await expect(rows(page)).toHaveCount(4)

	if (isMobile(page)) await page.goto('/?source=subscriptions')
	await page
		.getByRole('complementary', { name: 'Subscriptions', exact: true })
		.getByRole('tab', { name: /^Video:/ })
		.click()
	if (isMobile(page)) await page.goto('/?kind=video')
	await expect(rows(page)).toHaveCount(1)
	await expect(row(page, 'What keeps a bridge standing?')).toBeVisible()
})

test('the New posts control shows the unread total and Back returns to New posts', async ({
	page,
}) => {
	await readerFixture(page)
	await page.goto(isMobile(page) ? '/?source=subscriptions' : '/')
	const column = page.getByRole('complementary', {
		name: 'Subscriptions',
		exact: true,
	})
	const control = column.getByRole('link', { name: 'New posts, 4 unread' })
	await expect(control).toBeVisible()
	// Selected only while New posts is open (beside the column on desktop).
	if (isMobile(page)) await expect(control).not.toHaveAttribute('aria-current')
	else await expect(control).toHaveAttribute('aria-current', 'page')

	await column
		.getByRole('link', { name: /^Open Posts subscription: Increment/ })
		.click()
	await expect(
		posts(page).getByRole('heading', { name: 'Increment', level: 1 }),
	).toBeVisible()
	if (isMobile(page)) {
		// A Source opened from the list goes Back to the list.
		await posts(page)
			.getByRole('link', { name: 'Back to subscriptions' })
			.click()
		await expect(control).toBeVisible()
		await control.click()
		await expect(
			posts(page).getByRole('heading', { name: 'New posts', level: 1 }),
		).toBeVisible()
		// New posts is the first screen; its Back leads to the Subscriptions list.
		await posts(page)
			.getByRole('link', { name: 'Back to subscriptions' })
			.click()
		await expect(control).toBeVisible()
	} else {
		await expect(control).not.toHaveAttribute('aria-current', 'page')
		await posts(page).getByRole('link', { name: 'Back to New posts' }).click()
		await expect(page).toHaveURL(/\/$/)
		await expect(
			posts(page).getByRole('heading', { name: 'New posts', level: 1 }),
		).toBeVisible()
		await expect(control).toHaveAttribute('aria-current', 'page')
	}
})

test('mobile opens on New posts', async ({ page }) => {
	test.skip(
		(page.viewportSize()?.width ?? 0) >= 768,
		'Desktop shows the Subscriptions column beside it.',
	)
	await readerFixture(page)
	await page.goto('/')
	await expect(
		posts(page).getByRole('heading', { name: 'New posts', level: 1 }),
	).toBeVisible()
	await expect(
		page.getByRole('complementary', { name: 'Subscriptions', exact: true }),
	).toBeHidden()
})

test('Post lists load the next page of 50 as you scroll, without content', async ({
	page,
}) => {
	await readerFixture(page, { extraPosts: 70 })
	const sent = trackRequests(page)
	await page.goto(sourceUrl)
	await expect(rows(page)).toHaveCount(50)
	await rows(page).last().scrollIntoViewIfNeeded()
	await expect(rows(page)).toHaveCount(73)
	expect(sent.filter((request) => request === 'GET /feed/posts')).toHaveLength(
		2,
	)
	await expect(posts(page).getByText('73 posts')).toBeVisible()
	// Opening a Post loads its content.
	await row(page, 'Making room for the long view').click()
	await expect(
		page.locator('article').getByText('A little less friction'),
	).toBeVisible()
	expect(sent).toContain('GET /feed/post')
})

test('an article becomes read when it closes and leaves New posts; the next unread Post is selected', async ({
	page,
}) => {
	await readerFixture(page)
	const sent = trackRequests(page)
	await page.goto('/')
	await row(page, 'The quiet craft of maintaining software').click()
	await expect(
		page.locator('article').getByRole('heading', {
			name: 'The quiet craft of maintaining software',
		}),
	).toBeVisible()
	expect(sent).not.toContain('POST /feed/items/read')

	await backToList(page)
	await expect(
		row(page, 'The quiet craft of maintaining software'),
	).toHaveCount(0)
	expect(sent).toContain('POST /feed/items/read')
	await expect(
		row(page, 'The patient work of building a city'),
	).toHaveAttribute('aria-current', 'page')

	// A video keeps its read state and its place until media progress (#42).
	await row(page, 'What keeps a bridge standing?').click()
	await expect(page.locator('article')).toBeVisible()
	await backToList(page, 'escape')
	await expect(page).toHaveURL(/\/$/)
	await expect(row(page, 'What keeps a bridge standing?')).toBeVisible()
	await expect(unreadDot(page, 'What keeps a bridge standing?')).toHaveCount(1)
	expect(
		sent.filter((request) => request === 'POST /feed/items/read'),
	).toHaveLength(1)
})

test('a Post marked unread while open is not marked read when it closes', async ({
	page,
}) => {
	test.skip(
		isMobile(page),
		'The same rule; mobile reaches read state through the Post menu.',
	)
	await readerFixture(page)
	await page.goto(`${sourceUrl}&post=room`)
	const article = page.locator('article')
	await expect(article).toBeVisible()
	// Read it explicitly, then back to unread: the reader decided.
	const toggle = article.getByRole('button', { name: 'Mark read' }).first()
	await toggle.click()
	await article.getByRole('button', { name: 'Mark unread' }).first().click()
	await backToList(page)
	await expect(unreadDot(page, 'Making room for the long view')).toHaveCount(1)
})

test('Mark all as read in a Subscription marks the list, and Undo marks exactly those Posts unread', async ({
	page,
}) => {
	await readerFixture(page)
	await page.goto(sourceUrl)
	await expect(unreadDot(page, 'Making room for the long view')).toHaveCount(1)
	await posts(page).getByRole('button', { name: 'Mark all as read' }).click()
	await expect(toast(page)).toContainText('2 Posts marked as read')
	// Screen readers hear it from a live region that stays mounted.
	await expect(page.locator('[data-undo-announcement]')).toHaveText(
		'2 Posts marked as read',
	)
	await expect(posts(page).locator('[data-unread-dot]')).toHaveCount(0)
	// Not a dangerous action: no confirmation.
	await expect(page.getByRole('alertdialog')).toHaveCount(0)
	await toast(page).getByRole('button', { name: 'Undo' }).click()
	await expect(toast(page)).toHaveCount(0)
	await expect(unreadDot(page, 'Making room for the long view')).toHaveCount(1)
	await expect(
		unreadDot(page, 'The quiet craft of maintaining software'),
	).toHaveCount(1)
	await expect(unreadDot(page, 'Building tools that last')).toHaveCount(0)
})

test('Mark all as read in New posts covers only the filtered list and Undo brings it back', async ({
	page,
}) => {
	await readerFixture(page)
	await page.goto('/')
	await posts(page)
		.getByRole('searchbox', { name: 'Search post titles' })
		.fill('the')
	await expect(rows(page)).toHaveCount(3)
	await posts(page).getByRole('button', { name: 'Mark all as read' }).click()
	await expect(toast(page).getByText('3 Posts marked as read')).toBeVisible()
	await posts(page)
		.getByRole('searchbox', { name: 'Search post titles' })
		.fill('')
	await expect(rows(page)).toHaveCount(1)
	await expect(row(page, 'What keeps a bridge standing?')).toBeVisible()
	await page.getByRole('button', { name: 'Undo' }).click()
	await expect(rows(page)).toHaveCount(4)
})

test('the Undo toast leaves after about 8 seconds and a caught-up New posts says so', async ({
	page,
}) => {
	await readerFixture(page)
	await page.goto('/')
	await expect(rows(page)).toHaveCount(4)
	await posts(page).getByRole('button', { name: 'Mark all as read' }).click()
	await expect(
		posts(page).getByRole('heading', { name: 'You’re all caught up' }),
	).toBeVisible()
	await expect(toast(page).getByText('4 Posts marked as read')).toBeVisible()
	await expect(
		posts(page).getByRole('button', { name: 'Mark all as read' }),
	).toBeDisabled()
	await expect(toast(page).getByText('4 Posts marked as read')).toHaveCount(0, {
		timeout: 12_000,
	})
})

test(
	'review New posts, Back and the Undo toast',
	{ tag: '@visual' },
	async ({ page }, info) => {
		await readerFixture(page)
		await page.goto('/')
		await expect(rows(page)).toHaveCount(4)
		await page.screenshot({ path: info.outputPath('new-posts.png') })
		await posts(page).getByRole('button', { name: 'Mark all as read' }).click()
		await expect(toast(page).getByText('4 Posts marked as read')).toBeVisible()
		await page.screenshot({ path: info.outputPath('undo-toast.png') })
		await page.getByRole('button', { name: 'Undo' }).click()
		await page.goto(sourceUrl)
		await expect(rows(page)).toHaveCount(3)
		await page.screenshot({ path: info.outputPath('subscription-back.png') })
		await page.goto('/?source=subscriptions')
		await expect(
			page
				.getByRole('complementary', { name: 'Subscriptions', exact: true })
				.getByRole('link', { name: 'New posts, 4 unread' }),
		).toBeVisible()
		await page.screenshot({ path: info.outputPath('subscriptions-list.png') })
	},
)

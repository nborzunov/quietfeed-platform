import { test, expect, type Page } from '@playwright/test'
import type { NotificationItem } from '../../packages/web/src/lib/api.ts'
import { readerFixture, source, now } from './fixtures'

const other = 'https://worksinprogress.co/feed'
const at = (minutes: number) => new Date(+now - minutes * 60000).toISOString()

function mixedItems(extra = 0): NotificationItem[] {
	const items: NotificationItem[] = [
		{
			notificationId: 'n-digest',
			type: 'digest',
			createdAt: at(5),
			readAt: null,
			digest: {
				digestId: 'dig-1',
				frequency: 'daily',
				periodStart: at(1445),
				periodEnd: at(5),
				postCount: 7,
				titles: [
					'The quiet craft of maintaining software',
					'Building tools that last',
					'What keeps a bridge standing?',
				],
			},
		},
		{
			notificationId: 'n-burst',
			type: 'new_posts_burst',
			createdAt: at(30),
			readAt: null,
			source: { rssLink: other, feedTitle: 'Works in Progress', kind: 'posts' },
			postCount: 6,
		},
		{
			notificationId: 'n-post',
			type: 'new_post',
			createdAt: at(120),
			readAt: null,
			post: {
				postId: 'craft',
				title: 'The quiet craft of maintaining software',
				link: 'https://example.com/article',
			},
			source: { rssLink: source, feedTitle: 'Increment', kind: 'posts' },
		},
		{
			notificationId: 'n-read',
			type: 'new_post',
			createdAt: at(60 * 26),
			readAt: at(60 * 25),
			post: {
				postId: 'tools',
				title: 'Building tools that last',
				link: 'https://example.com/article',
			},
			source: { rssLink: source, feedTitle: 'Increment', kind: 'posts' },
		},
	]
	for (let index = 0; index < extra; index++)
		items.push({
			notificationId: `n-old-${index}`,
			type: 'new_post',
			createdAt: at(60 * 48 + index),
			readAt: at(60 * 40),
			post: {
				postId: 'room',
				title: `Older Post ${index + 1}`,
				link: 'https://example.com/article',
			},
			source: { rssLink: source, feedTitle: 'Increment', kind: 'posts' },
		})
	return items
}

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 0) < 768

/** Opens the feed: the rail bell panel on desktop, the full page on mobile. */
async function openFeed(page: Page) {
	await page.goto('/')
	if (isMobile(page)) {
		await page.locator('[data-mobile-bell]').click()
		await expect(page).toHaveURL(/\/notifications$/)
		return page.getByRole('main')
	}
	await page.locator('[data-feed-bell]').click()
	return page.getByRole('dialog', { name: 'Notifications' })
}

test('review notification feed with mixed unread and read items', async ({
	page,
}, info) => {
	await readerFixture(page, { notifications: mixedItems() })
	await page.goto('/')
	await expect(
		page
			.getByRole('button', { name: 'Notifications, 3 unread' })
			.or(page.getByRole('link', { name: 'Notifications, 3 unread' })),
	).toBeVisible()
	const feed = await openFeed(page)
	await expect(feed.locator('[data-notification]')).toHaveCount(4)
	await expect(feed.locator('[data-unread="true"]')).toHaveCount(3)
	await expect(feed.getByText('Works in Progress: 6 new Posts')).toBeVisible()
	await expect(feed.getByText('Your daily Digest')).toBeVisible()
	await expect(feed.getByText('+4 more')).toBeVisible()
	await expect(
		feed.getByRole('link', { name: 'Notification settings' }),
	).toHaveAttribute('href', '/settings?tab=notifications')
	await expect(
		feed.getByRole('link', { name: 'Digest history' }),
	).toHaveAttribute('href', '/digests')
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true)
	await page.screenshot({ path: info.outputPath('notification-feed.png') })
})

test('review notification feed empty state', async ({ page }, info) => {
	await readerFixture(page)
	const feed = await openFeed(page)
	await expect(
		feed.getByRole('heading', { name: 'No notifications yet' }),
	).toBeVisible()
	await page.screenshot({
		path: info.outputPath('notification-feed-empty.png'),
	})
})

test('opening a notification goes to its target and marks it read', async ({
	page,
}) => {
	const items = mixedItems()
	const { notificationRequests: requests } = await readerFixture(page, {
		notifications: items,
	})
	const feed = await openFeed(page)
	await feed
		.getByRole('link', { name: /Works in Progress: 6 new Posts/ })
		.click()
	await expect(page).toHaveURL(/\/\?source=r_\w+&unread=1$/)
	await expect
		.poll(() => requests)
		.toContain('POST /notifications/n-burst/read')
	expect(
		items.find((i) => i.notificationId === 'n-burst')!.readAt,
	).not.toBeNull()
	// The Source opens with its unread filter on.
	await expect(
		page.getByRole('heading', { name: 'Works in Progress' }),
	).toBeVisible()
	if (!isMobile(page))
		await expect(
			page.getByRole('button', { name: 'Notifications, 2 unread' }),
		).toBeVisible()
	// The unread filter is on: only the unread Posts remain listed.
	await expect(
		page.getByRole('link', { name: /The patient work of building a city/ }),
	).toBeVisible()
})

test('opening a new Post notification opens that Post and marks it read', async ({
	page,
}) => {
	const items = mixedItems()
	const { notificationRequests: requests } = await readerFixture(page, {
		notifications: items,
	})
	const feed = await openFeed(page)
	await feed
		.getByRole('link', { name: /The quiet craft of maintaining software/ })
		.last()
		.click()
	await expect(page).toHaveURL(/post=craft/)
	await expect.poll(() => requests).toContain('POST /notifications/n-post/read')
	expect(
		items.find((i) => i.notificationId === 'n-post')!.readAt,
	).not.toBeNull()
})

test('opening a Post from a link reads its notification on the server', async ({
	page,
}) => {
	const items = mixedItems()
	const { notificationRequests: requests } = await readerFixture(page, {
		notifications: items,
	})
	await page.goto(`/?source=${encodeURIComponent(source)}&post=craft`)
	await expect
		.poll(() => requests)
		.toContain('POST /notifications/read-by-post')
	expect(
		items.find((i) => i.notificationId === 'n-post')!.readAt,
	).not.toBeNull()
	expect(requests).not.toContain('POST /notifications/n-burst/read')
})

test('a Digest notification links to its Digest page', async ({ page }) => {
	await readerFixture(page, { notifications: mixedItems() })
	const feed = await openFeed(page)
	await expect(
		feed.getByRole('link', { name: /Your daily Digest/ }),
	).toHaveAttribute('href', '/digests/dig-1')
})

test('mark all read clears the unread styling and badge', async ({ page }) => {
	await readerFixture(page, { notifications: mixedItems() })
	const feed = await openFeed(page)
	await feed.getByRole('button', { name: 'Mark all read' }).click()
	await expect(feed.locator('[data-unread="true"]')).toHaveCount(0)
	await expect(
		feed.getByRole('button', { name: 'Mark all read' }),
	).toBeDisabled()
})

test('load more appends the next page', async ({ page }) => {
	await readerFixture(page, { notifications: mixedItems(21) })
	const feed = await openFeed(page)
	await expect(feed.locator('[data-notification]')).toHaveCount(20)
	await feed.getByRole('button', { name: 'Load more' }).click()
	await expect(feed.locator('[data-notification]')).toHaveCount(25)
	await expect(feed.getByRole('button', { name: 'Load more' })).toHaveCount(0)
})

import { expect, test, type Page } from './test'
import { m } from '../copy'
import { readerFixture, source } from './fixtures'
import { connectLiveEvents } from './live-events'

/*
 * The reader with its live stream connected. The other specs run on the polling
 * fallback, so each of these also proves that nothing was fetched to find out.
 */

const user = 'visual-review'
const title = 'The quiet craft of maintaining software'

async function openLive(page: Page, address: string) {
	const api = await readerFixture(page)
	const live = await connectLiveEvents(page, api)
	const requests: string[] = []
	page.on('request', (request) => {
		const { pathname } = new URL(request.url())
		if (pathname.startsWith('/api/')) requests.push(pathname)
	})
	await page.goto(address)
	await expect(
		page.getByRole('link', { name: m.openPost(title) }),
	).toBeVisible()
	await expect.poll(live.connections).toBe(1)
	// Going live reloads once what may have changed since the page loaded.
	await expect
		.poll(() => requests.filter((path) => path === '/api/notifications').length)
		.toBe(2)
	return { api, live, requests }
}

test('a Post found while the page loads, before its stream is open, still counts', async ({
	page,
}) => {
	const api = await readerFixture(page)
	await connectLiveEvents(page, api)
	let open = () => {}
	const opened = new Promise<void>((resolve) => (open = resolve))
	await page.route('**/api/events*', async (route) => {
		await opened
		await route.fallback()
	})
	const badge = (count: number) =>
		page
			.getByRole('navigation', { name: m.mainNavigation })
			.getByRole('link', { name: m.unreadCount(m.subscriptions, count) })
	await page.goto('/')
	await expect(badge(4)).toBeVisible()

	// Nobody hears this one: the page has its counts, and no stream yet.
	api.publish(source, 'Found in between')
	await expect(badge(4)).toBeVisible()
	open()

	await expect(badge(5)).toBeVisible()
	await expect(
		page.getByRole('button', { name: m.live.showNewPosts(1) }),
	).toBeVisible()
})

test('a Post the crawler finds appears as the new-Posts bar over the open Source', async ({
	page,
}) => {
	const { api, live, requests } = await openLive(
		page,
		`/?source=${encodeURIComponent(source)}`,
	)
	const bar = page.getByRole('button', { name: m.live.showNewPosts(1) })
	await expect(bar).toHaveCount(0)
	requests.length = 0

	// The crawl publishes `posts.discovered` and `unread.changed`.
	api.publish(source, 'A freshly crawled story')

	await expect(bar).toBeVisible()
	const fresh = page.getByRole('link', {
		name: m.openPost('A freshly crawled story'),
	})
	await expect(fresh).toHaveCount(0)
	expect(requests).toEqual([])
	await bar.click()
	await expect(fresh).toBeVisible()
	await expect(bar).toHaveCount(0)
	expect(live.connections()).toBe(1)
})

test('the unread badge follows unread.changed', async ({ page }) => {
	const { live, requests } = await openLive(page, '/')
	const badge = (count: number) =>
		page
			.getByRole('navigation', { name: m.mainNavigation })
			.getByRole('link', { name: m.unreadCount(m.subscriptions, count) })
	await expect(badge(4)).toBeVisible()
	requests.length = 0

	live.push('unread.changed', {
		userId: user,
		kind: 'posts',
		unreadTotal: 37,
		sources: [{ rssLink: source, unreadCount: 35 }],
	})

	await expect(badge(37)).toBeVisible()
	expect(requests).toEqual([])
})

test('a Post read in another tab shows as read here', async ({ page }) => {
	const { live, requests } = await openLive(
		page,
		`/?source=${encodeURIComponent(source)}`,
	)
	const unreadDot = page
		.getByRole('region', { name: m.posts })
		.getByRole('listitem')
		.filter({ has: page.getByRole('link', { name: m.openPost(title) }) })
		.locator('[data-unread-dot]')
	await expect(unreadDot).toHaveCount(1)
	requests.length = 0

	live.push('userPost.changed', {
		userId: user,
		postId: 'craft',
		rssLink: source,
		read: true,
		favoriteAt: '2026-11-19T08:30:00.000Z',
		laterAt: '2026-11-18T08:30:00.000Z',
	})

	await expect(unreadDot).toHaveCount(0)
	expect(requests).toEqual([])
})

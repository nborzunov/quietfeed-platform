import { test, expect, type Page } from '@playwright/test'
import type {
	NotificationItem,
	PostSummary,
} from '../../packages/web/src/lib/api.ts'
import { readerFixture, source, now } from './fixtures'

const sourceUrl = `/?source=${encodeURIComponent(source)}`
const isMobile = (page: Page) => (page.viewportSize()?.width ?? 0) < 768

/**
 * The fixtures refuse the live stream, so the reader runs on its fallback:
 * a focus (or the 60 s poll) refetches and fills the same live state the
 * stream would. A new Post on the server then shows as the "N new Posts" bar.
 */
async function serverGetsNewPost(page: Page) {
	let base: PostSummary[] | undefined
	let arrived = false
	page.on('response', async (response) => {
		if (!base && new URL(response.url()).pathname === '/api/feed/posts')
			base = ((await response.json()) as { posts: PostSummary[] }).posts
	})
	await page.route('**/api/feed/posts?*', async (route) => {
		if (!arrived || !base) return route.fallback()
		await route.fulfill({
			json: {
				ok: true,
				nextCursor: null,
				foundBefore: now.toISOString(),
				count: base.length + 1,
				listCount: base.length + 1,
				posts: [
					{
						...base[0]!,
						postId: 'fresh',
						title: 'A freshly crawled story',
						read: false,
						favoriteAt: undefined,
						laterAt: undefined,
					},
					...base,
				],
			},
		})
	})
	return {
		arrive: () => {
			arrived = true
		},
	}
}

test('new Posts appear as a bar above the open Source and load only when chosen', async ({
	page,
}, testInfo) => {
	await readerFixture(page)
	const server = await serverGetsNewPost(page)
	await page.goto(sourceUrl)
	const list = page.getByRole('region', { name: 'Posts' })
	await expect(
		list.getByRole('link', { name: /^Open post:/ }).first(),
	).toBeVisible()
	server.arrive()
	await page.evaluate(() => window.dispatchEvent(new Event('focus')))
	const bar = page.getByRole('button', { name: 'Show 1 new Post' })
	await expect(bar).toBeVisible()
	await expect(bar).toContainText('1 new Post')
	await expect(
		page.getByRole('link', { name: 'Open post: A freshly crawled story' }),
	).toHaveCount(0)
	await page.screenshot({ path: testInfo.outputPath('new-posts-bar.png') })
	await bar.click()
	await expect(
		page.getByRole('link', { name: 'Open post: A freshly crawled story' }),
	).toBeVisible()
	await expect(bar).toHaveCount(0)
})

test('mobile: Notifications stay one tap away from every view through More', async ({
	page,
}, testInfo) => {
	test.skip(!isMobile(page), 'The desktop rail keeps its own bell.')
	const unread: NotificationItem = {
		notificationId: 'n1',
		type: 'new_posts_burst',
		createdAt: now.toISOString(),
		readAt: null,
		source: { rssLink: source, feedTitle: 'Increment', kind: 'posts' },
		postCount: 4,
	}
	await readerFixture(page, { notifications: [unread] })
	await page.goto(sourceUrl)
	// The Subscriptions header (and its bell) is hidden while a Source is open.
	const more = page.getByRole('button', {
		name: 'More, 1 unread notifications',
	})
	await expect(more).toBeVisible()
	await page.screenshot({ path: testInfo.outputPath('mobile-more-badge.png') })
	await more.click()
	const item = page.getByRole('menuitem', { name: /Notifications/ })
	await expect(item).toContainText('1')
	await page.screenshot({ path: testInfo.outputPath('mobile-more-menu.png') })
	await item.click()
	await expect(page).toHaveURL(/\/notifications$/)
})

test('a Source loading its older Posts shows the usual refreshing state @visual', async ({
	page,
}, testInfo) => {
	const channel = 'https://youtube.com/channel/practical'
	await readerFixture(page, { loadingOlderPosts: [channel] })
	await page.goto(`/?source=${encodeURIComponent(channel)}`)

	const refreshing = page.getByRole('button', { name: 'Refreshing…' })
	await expect(refreshing).toBeVisible()
	await expect(refreshing).toHaveAttribute('data-refreshing', 'true')
	await expect(
		page.getByRole('status').filter({ hasText: 'Refreshing…' }),
	).toHaveCount(1)
	await page.screenshot({
		path: testInfo.outputPath('older-posts-refreshing.png'),
	})

	// Another Source without a load shows no refreshing state.
	await page.goto(sourceUrl)
	await expect(page.getByRole('button', { name: 'Refreshing…' })).toHaveCount(0)
})

/** The fixtures poll on focus; each focus needs a later clock to count. */
async function poll(page: Page, minutes: number) {
	await page.clock.setFixedTime(new Date(+now + minutes * 60_000))
	await page.evaluate(() => window.dispatchEvent(new Event('focus')))
}

test('the end of a list loading older Posts shows "Loading older posts…", asks for them sooner and continues as they arrive @visual', async ({
	page,
}, testInfo) => {
	const channel = 'https://youtube.com/channel/practical'
	const fixture = await readerFixture(page, { loadingOlderPosts: [channel] })
	await page.goto(`/?source=${encodeURIComponent(channel)}`)
	const list = page.getByRole('region', { name: 'Posts' })
	const rows = list.getByRole('link', { name: /^Open post:/ })
	await expect(rows).toHaveCount(1)
	const loadingOlder = list
		.getByRole('status')
		.filter({ hasText: 'Loading older posts…' })
	await expect(loadingOlder).toBeVisible()
	await expect
		.poll(() => fixture.listEndRequests)
		.toEqual([`subscription ${channel}`])
	await page.screenshot({
		path: testInfo.outputPath('loading-older-posts.png'),
	})

	fixture.storeOlderPosts(channel, 3)
	await poll(page, 1)
	await expect(rows).toHaveCount(4)
	await expect(
		list.getByRole('link', {
			name: /^Open post: Practical Engineering from the archive 1/,
		}),
	).toBeVisible()
	// Still loading: the row stays at the new end and asks again for that end.
	await expect(loadingOlder).toBeVisible()
	await expect.poll(() => fixture.listEndRequests.length).toBe(2)
	await expect(page.getByRole('button', { name: /new Post/ })).toHaveCount(0)
	await page.screenshot({
		path: testInfo.outputPath('older-posts-continued.png'),
	})

	fixture.storeOlderPosts(channel, 2)
	fixture.finishOlderPosts(channel)
	await poll(page, 2)
	await expect(rows).toHaveCount(6)
	await expect(loadingOlder).toHaveCount(0)
	await expect(list.getByText('No posts yet')).toHaveCount(0)
})

test('a Topic waits at its end for each of its Sources still loading older Posts', async ({
	page,
}) => {
	const channel = 'https://youtube.com/channel/practical'
	const fixture = await readerFixture(page, {
		loadingOlderPosts: [channel],
		topics: {
			topics: [{ id: 'eng', parentId: null, name: 'Engineering', position: 0 }],
			places: { [source]: 'eng', [channel]: 'eng' },
		},
	})
	await page.goto(`/?source=${encodeURIComponent('topic:eng')}`)
	const list = page.getByRole('region', { name: 'Posts' })
	const rows = list.getByRole('link', { name: /^Open post:/ })
	// Read Posts show in a Topic too (owner, 2026-12-08).
	await expect(rows).toHaveCount(4)
	await expect(
		list.getByRole('status').filter({ hasText: 'Loading older posts…' }),
	).toBeVisible()
	await expect.poll(() => fixture.listEndRequests).toEqual(['topic eng'])

	fixture.storeOlderPosts(channel, 2)
	fixture.finishOlderPosts(channel)
	await poll(page, 1)
	await expect(rows).toHaveCount(6)
	await expect(
		list.getByRole('status').filter({ hasText: 'Loading older posts…' }),
	).toHaveCount(0)
})

test('a list whose Sources load nothing older, or with the Unread filter, never waits for older Posts', async ({
	page,
}) => {
	const channel = 'https://youtube.com/channel/practical'
	const fixture = await readerFixture(page, { loadingOlderPosts: [channel] })
	await page.goto(sourceUrl)
	const list = page.getByRole('region', { name: 'Posts' })
	await expect(list.getByRole('link', { name: /^Open post:/ })).toHaveCount(3)
	await page.goto(`/?source=${encodeURIComponent(channel)}&unread=1`)
	await expect(list.getByRole('link', { name: /^Open post:/ })).toHaveCount(1)
	await expect(list.getByText('Loading older posts…')).toHaveCount(0)
	expect(fixture.listEndRequests).toEqual([])
})

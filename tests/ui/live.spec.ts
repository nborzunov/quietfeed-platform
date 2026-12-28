import { test, expect, type Page } from './test'
import type {
	NotificationItem,
	PostSummary,
} from '../../packages/web/src/lib/api.ts'
import { readerFixture, source, now } from './fixtures'
import { ANY, m, startsWith } from '../copy'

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
				endCursor: String(base.length + 1),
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
	const list = page.getByRole('region', { name: m.posts })
	await expect(
		list.getByRole('link', { name: startsWith(m.openPost(ANY)) }).first(),
	).toBeVisible()
	server.arrive()
	await page.evaluate(() => window.dispatchEvent(new Event('focus')))
	const bar = page.getByRole('button', { name: m.live.showNewPosts(1) })
	await expect(bar).toBeVisible()
	await expect(bar).toContainText(m.live.newPosts(1))
	await expect(
		page.getByRole('link', { name: m.openPost('A freshly crawled story') }),
	).toHaveCount(0)
	await page.screenshot({ path: testInfo.outputPath('new-posts-bar.png') })
	await bar.click()
	await expect(
		page.getByRole('link', { name: m.openPost('A freshly crawled story') }),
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
		name: m.live.more(1),
	})
	await expect(more).toBeVisible()
	await page.screenshot({ path: testInfo.outputPath('mobile-more-badge.png') })
	await more.click()
	const item = page.getByRole('menuitem', { name: m.notifyFeed.title })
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

	const refreshing = page.getByRole('button', { name: m.live.refreshing })
	await expect(refreshing).toBeVisible()
	await expect(refreshing).toHaveAttribute('data-refreshing', 'true')
	await expect(
		page.getByRole('status').filter({ hasText: m.live.refreshing }),
	).toHaveCount(1)
	await page.screenshot({
		path: testInfo.outputPath('older-posts-refreshing.png'),
	})

	// Another Source without a load shows no refreshing state.
	await page.goto(sourceUrl)
	await expect(
		page.getByRole('button', { name: m.live.refreshing }),
	).toHaveCount(0)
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
	const list = page.getByRole('region', { name: m.posts })
	const rows = list.getByRole('link', { name: startsWith(m.openPost(ANY)) })
	await expect(rows).toHaveCount(1)
	const loadingOlder = list
		.getByRole('status')
		.filter({ hasText: m.loadingOlderPosts })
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
			name: startsWith(m.openPost('Practical Engineering from the archive 1')),
		}),
	).toBeVisible()
	// Still loading: the row stays at the new end and asks again for that end.
	await expect(loadingOlder).toBeVisible()
	await expect.poll(() => fixture.listEndRequests.length).toBe(2)
	await expect(
		page.getByRole('button', {
			name: startsWith([m.live.showNewPosts(1), m.live.showNewPosts(ANY)]),
		}),
	).toHaveCount(0)
	await page.screenshot({
		path: testInfo.outputPath('older-posts-continued.png'),
	})

	fixture.storeOlderPosts(channel, 2)
	fixture.finishOlderPosts(channel)
	await poll(page, 2)
	await expect(rows).toHaveCount(6)
	await expect(loadingOlder).toHaveCount(0)
	await expect(list.getByText(m.noPostsYet)).toHaveCount(0)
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
	const list = page.getByRole('region', { name: m.posts })
	const rows = list.getByRole('link', { name: startsWith(m.openPost(ANY)) })
	// Read Posts show in a Topic too (owner, 2026-12-08).
	await expect(rows).toHaveCount(4)
	await expect(
		list.getByRole('status').filter({ hasText: m.loadingOlderPosts }),
	).toBeVisible()
	await expect.poll(() => fixture.listEndRequests).toEqual(['topic eng'])

	fixture.storeOlderPosts(channel, 2)
	fixture.finishOlderPosts(channel)
	await poll(page, 1)
	await expect(rows).toHaveCount(6)
	await expect(
		list.getByRole('status').filter({ hasText: m.loadingOlderPosts }),
	).toHaveCount(0)
})

test('a list whose Sources load nothing older, or with the Unread filter, never waits for older Posts', async ({
	page,
}) => {
	const channel = 'https://youtube.com/channel/practical'
	const fixture = await readerFixture(page, { loadingOlderPosts: [channel] })
	await page.goto(sourceUrl)
	const list = page.getByRole('region', { name: m.posts })
	await expect(
		list.getByRole('link', { name: startsWith(m.openPost(ANY)) }),
	).toHaveCount(3)
	await page.goto(`/?source=${encodeURIComponent(channel)}&unread=1`)
	await expect(
		list.getByRole('link', { name: startsWith(m.openPost(ANY)) }),
	).toHaveCount(1)
	await expect(list.getByText(m.loadingOlderPosts)).toHaveCount(0)
	expect(fixture.listEndRequests).toEqual([])
})

const failedNote = m.olderPostsFailed

test('a Source whose older Posts kept failing ends its list with a quiet note, no toast, until a retry works @visual', async ({
	page,
}, testInfo) => {
	const channel = 'https://youtube.com/channel/practical'
	const fixture = await readerFixture(page, {
		olderPostsStates: { [channel]: 'failed' },
	})
	await page.goto(`/?source=${encodeURIComponent(channel)}`)
	const list = page.getByRole('region', { name: m.posts })
	await expect(
		list.getByRole('link', { name: startsWith(m.openPost(ANY)) }),
	).toHaveCount(1)
	const note = list.getByRole('status').filter({ hasText: failedNote })
	await expect(note).toBeVisible()
	// The reader didn't start it: no toast, no refresh failure, no waiting row.
	await expect(page.getByRole('alert')).toHaveCount(0)
	await expect(page.locator('[data-toast]')).toHaveCount(0)
	await expect(list.getByText(m.loadingOlderPosts)).toHaveCount(0)
	await expect(
		page.getByRole('button', { name: m.live.refreshing }),
	).toHaveCount(0)
	expect(fixture.listEndRequests).toEqual([])
	await page.screenshot({ path: testInfo.outputPath('older-posts-failed.png') })

	// The next day's retry stored its pages: the note goes away.
	fixture.storeOlderPosts(channel, 2)
	fixture.setOlderPosts(channel, 'complete')
	await poll(page, 1)
	await expect(
		list.getByRole('link', { name: startsWith(m.openPost(ANY)) }),
	).toHaveCount(3)
	await expect(list.getByText(failedNote)).toHaveCount(0)

	// The Unread filter hides older Posts, so it says nothing about them.
	fixture.setOlderPosts(channel, 'failed')
	await page.goto(`/?source=${encodeURIComponent(channel)}&unread=1`)
	await expect(
		list.getByRole('link', { name: startsWith(m.openPost(ANY)) }),
	).toHaveCount(1)
	await expect(list.getByText(failedNote)).toHaveCount(0)
})

for (const platform of ['medium', 'twitch'] as const)
	test(`a Source on ${platform}, which gives only part of its history, says so and leads to that platform’s page @visual`, async ({
		page,
	}, testInfo) => {
		const channel = 'https://youtube.com/channel/practical'
		await readerFixture(page, {
			olderPostsStates: { [channel]: 'complete' },
			partialHistories: { [channel]: platform },
		})
		await page.goto(`/?source=${encodeURIComponent(channel)}`)
		const list = page.getByRole('region', { name: m.posts })
		await expect(list.getByText(m.partialHistory[platform])).toBeVisible()
		await page.screenshot({ path: testInfo.outputPath('partial-history.png') })
		const { title } = m.help.integrations.pages[platform]
		await list
			.getByRole('link', { name: m.help.integrations.about(title) })
			.click()
		await expect(
			page.getByRole('main').getByRole('heading', { name: title, level: 1 }),
		).toBeVisible()
	})

test('an unreachable Source says that checking stopped and that Refresh tries again @visual', async ({
	page,
}, testInfo) => {
	const channel = 'https://youtube.com/channel/practical'
	const fixture = await readerFixture(page, {
		olderPostsStates: { [channel]: 'unreachable' },
	})
	fixture.setRefreshError(channel, 'source-unreachable')
	await page.goto(`/?source=${encodeURIComponent(channel)}`)
	const list = page.getByRole('region', { name: m.posts })
	await expect(page.getByText(m.errors.sourceUnreachable)).toBeVisible()
	await expect(
		list.getByRole('status').filter({
			hasText: m.olderPostsUnreachable,
		}),
	).toBeVisible()
	await expect(page.getByText('tomorrow')).toHaveCount(0)
	await expect(
		page.getByRole('button', {
			name: m.shortcuts.actions['subscription.refresh'],
			exact: true,
		}),
	).toHaveAttribute('aria-disabled', 'false')
	await page.screenshot({
		path: testInfo.outputPath('source-unreachable.png'),
	})
})

test('a Source that loaded its whole history ends its list with no note @visual', async ({
	page,
}, testInfo) => {
	const channel = 'https://youtube.com/channel/practical'
	await readerFixture(page, {
		olderPostsStates: { [channel]: 'complete', [source]: 'complete' },
	})
	await page.goto(`/?source=${encodeURIComponent(channel)}`)
	const list = page.getByRole('region', { name: m.posts })
	await expect(
		list.getByRole('link', { name: startsWith(m.openPost(ANY)) }),
	).toHaveCount(1)
	await expect(list.locator('[data-older-posts-note]')).toHaveCount(0)
	await page.screenshot({
		path: testInfo.outputPath('older-posts-complete.png'),
	})

	await page.goto(sourceUrl)
	await expect(
		list.getByRole('link', { name: startsWith(m.openPost(ANY)) }),
	).toHaveCount(3)
	await expect(list.locator('[data-older-posts-note]')).toHaveCount(0)
})

test('a Topic names its Sources whose older Posts failed; one that loaded its whole history is not named @visual', async ({
	page,
}, testInfo) => {
	const channel = 'https://youtube.com/channel/practical'
	await readerFixture(page, {
		olderPostsStates: { [channel]: 'failed', [source]: 'complete' },
		topics: {
			topics: [{ id: 'eng', parentId: null, name: 'Engineering', position: 0 }],
			places: { [source]: 'eng', [channel]: 'eng' },
		},
	})
	await page.goto(`/?source=${encodeURIComponent('topic:eng')}`)
	const list = page.getByRole('region', { name: m.posts })
	await expect(
		list.getByRole('link', { name: startsWith(m.openPost(ANY)) }),
	).toHaveCount(4)
	await expect(
		list.getByRole('status').filter({
			hasText: m.olderPostsFailedFrom(['Practical Engineering']),
		}),
	).toBeVisible()
	const notes = list.locator('[data-older-posts-note]')
	await expect(notes).toHaveCount(1)
	await expect(notes).not.toContainText('Increment')
	await list
		.locator('[data-older-posts-note="failed"]')
		.scrollIntoViewIfNeeded()
	await page.screenshot({ path: testInfo.outputPath('older-posts-topic.png') })

	// A search that matches nothing says so, rather than only the note.
	await page.getByPlaceholder(m.filterByTitle).fill('zzz')
	await expect(list.getByText(m.noMatchingPosts)).toBeVisible()
	await expect(list.locator('[data-older-posts-note]')).toHaveCount(0)
})

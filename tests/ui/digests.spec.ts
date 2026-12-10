import { expect, test, type Page } from '@playwright/test'
import type {
	DigestDetail,
	DigestPost,
	DigestSummary,
} from '../../packages/web/src/lib/api.ts'
import { fixtureOrigin, readerFixture, source } from './fixtures'

const progress = 'https://worksinprogress.co/feed'
const practical = 'https://youtube.com/channel/practical'

function summary(
	digestId: string,
	day: number,
	postCount: number,
	frequency: 'daily' | 'weekly' = 'daily',
): DigestSummary {
	const end = new Date(Date.UTC(2026, 10, day, 12))
	const start = new Date(+end - (frequency === 'weekly' ? 7 : 1) * 86_400_000)
	return {
		digestId,
		frequency,
		periodStart: start.toISOString(),
		periodEnd: end.toISOString(),
		createdAt: new Date(+end + 120_000).toISOString(),
		postCount,
	}
}

function post(
	postId: string,
	rssLink: string,
	title: string,
	read: boolean,
	marks: Partial<Pick<DigestPost, 'favoriteAt' | 'laterAt'>> = {},
): DigestPost {
	return {
		postId,
		rssLink,
		title,
		link: `https://example.com/${postId}`,
		pubDate: '2026-11-18T08:00:00Z',
		content: '',
		contentSnippet: `A short note about ${title.toLowerCase()}.`,
		read,
		...marks,
	}
}

/** Serves `/api/digests…` and the Post actions for Digest Posts, on top of `readerFixture`. */
async function digestFixture(page: Page, options: { empty?: boolean } = {}) {
	await readerFixture(page)
	const history = options.empty
		? []
		: [
				summary('d19', 19, 3),
				summary('d18', 18, 12),
				summary('w14', 14, 31, 'weekly'),
				summary('d13', 13, 2),
			]
	const detail: DigestDetail = {
		digest: history[0] ?? summary('d19', 19, 3),
		unreadCount: 2,
		groups: [
			{
				source: { rssLink: source, feedTitle: 'Increment', kind: 'posts' },
				posts: [
					post(
						'craft',
						source,
						'The quiet craft of maintaining software',
						false,
						{
							favoriteAt: '2026-11-19T08:30:00Z',
						},
					),
					post('tools', source, 'Building tools that last', true),
				],
			},
			{
				source: {
					rssLink: practical,
					feedTitle: 'Practical Engineering',
					kind: 'video',
				},
				posts: [
					post('bridges', practical, 'What keeps a bridge standing?', false, {
						laterAt: '2026-11-19T08:45:00Z',
					}),
				],
			},
		],
	}
	const all = detail.groups.flatMap((group) => group.posts)
	await page.route(
		(url) =>
			url.origin === fixtureOrigin && url.pathname.startsWith('/api/digests'),
		async (route) => {
			const url = new URL(route.request().url())
			const path = url.pathname.replace(/^\/api/, '')
			if (path === '/digests') {
				const cursor = url.searchParams.get('cursor')
				return route.fulfill({
					json: cursor
						? { ok: true, digests: history.slice(2), nextCursor: null }
						: {
								ok: true,
								digests: history.slice(0, 2),
								nextCursor: history.length > 2 ? 'page-2' : null,
							},
				})
			}
			if (path === '/digests/d19')
				return route.fulfill({ json: { ok: true, ...detail } })
			return route.fulfill({
				status: 404,
				json: {
					error: 'digest-not-found',
					message: 'This digest does not exist',
				},
			})
		},
	)
	await page.route(
		(url) =>
			url.origin === fixtureOrigin &&
			/^\/api\/feed\/items\/(read|collection)$/.test(url.pathname),
		async (route) => {
			const body = route.request().postDataJSON()
			const item = all.find((entry) => entry.postId === body.postId)!
			if (route.request().url().endsWith('/read')) {
				item.read = !item.read
				return route.fulfill({ json: { postId: item.postId, read: item.read } })
			}
			const key = body.collection === 'favorite' ? 'favoriteAt' : 'laterAt'
			item[key] = item[key] ? undefined : '2026-11-19T09:00:00Z'
			// Like the API: the Post's Favorite and Later after the toggle.
			return route.fulfill({
				json: {
					ok: true,
					postId: item.postId,
					favoriteAt: item.favoriteAt,
					laterAt: item.laterAt,
				},
			})
		},
	)
}

async function noHorizontalOverflow(page: Page) {
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true)
}

test('the Notification feed footer links to Digest history, once', async ({
	page,
}, testInfo) => {
	await digestFixture(page)
	await page.goto('/?source=subscriptions')
	// The Subscriptions column no longer repeats the link.
	await expect(
		page
			.getByRole('complementary', { name: 'Subscriptions' })
			.getByRole('link', { name: 'Digest history' }),
	).toHaveCount(0)
	const mobile = (page.viewportSize()?.width ?? 0) < 768
	if (mobile) await page.locator('[data-mobile-bell]').click()
	else await page.locator('[data-feed-bell]').click()
	const feed = mobile
		? page.getByRole('main')
		: page.getByRole('dialog', { name: 'Notifications' })
	const link = feed.getByRole('link', { name: 'Digest history' })
	await expect(link).toHaveCount(1)
	await expect(link).toBeVisible()
	await page.screenshot({ path: testInfo.outputPath('feed-footer.png') })
	await link.click()
	await expect(page).toHaveURL(/\/digests$/)
	await expect(
		page.getByRole('heading', { level: 1, name: 'Digest history' }),
	).toBeVisible()
})

test('history lists Digests newest first with date and count, then older pages', async ({
	page,
}, testInfo) => {
	await digestFixture(page)
	await page.goto('/digests')
	const rows = page.getByRole('main').getByRole('listitem')
	await expect(rows).toHaveCount(2)
	await expect(rows.nth(0)).toContainText(/Thursday,? 19 November/)
	await expect(rows.nth(0)).toContainText('Daily Digest · 3 posts')
	await expect(rows.nth(1)).toContainText('12 posts')
	await noHorizontalOverflow(page)
	await page.getByRole('button', { name: 'Show older Digests' }).click()
	await expect(rows).toHaveCount(4)
	await expect(rows.nth(2)).toContainText(/7\s*[–-]\s*14 November/)
	await expect(rows.nth(2)).toContainText('Weekly Digest · 31 posts')
	await expect(
		page.getByRole('button', { name: 'Show older Digests' }),
	).toHaveCount(0)
	await page.screenshot({
		path: testInfo.outputPath('digest-history.png'),
		fullPage: true,
	})

	await page
		.getByRole('link', { name: /^Open Daily Digest, Thursday,? 19 November/ })
		.click()
	await expect(page).toHaveURL(/\/digests\/d19$/)
	await expect(
		page.getByRole('heading', { level: 1, name: 'Daily Digest' }),
	).toBeVisible()
})

test('empty history explains Digests and links to their settings', async ({
	page,
}, testInfo) => {
	await digestFixture(page, { empty: true })
	await page.goto('/digests')
	await expect(
		page.getByRole('heading', { name: 'No Digests yet' }),
	).toBeVisible()
	await expect(
		page.getByRole('link', { name: 'Digest settings' }),
	).toHaveAttribute('href', '/settings?tab=notifications')
	await page.screenshot({
		path: testInfo.outputPath('digest-history-empty.png'),
	})
})

test('a Digest groups Posts by Source, filters Unread and runs Post actions', async ({
	page,
}, testInfo) => {
	await digestFixture(page)
	await page.goto('/digests/d19')
	const main = page.getByRole('main')
	await expect(main.getByRole('heading', { level: 2 })).toHaveText([
		'Increment',
		'Practical Engineering',
	])
	await expect(main.getByText('2 of 3 unread')).toBeVisible()
	await expect(
		main.getByRole('link', { name: 'Open post: Building tools that last' }),
	).toHaveAttribute('href', /source=r_.*&post=tools/)
	await noHorizontalOverflow(page)
	await page.screenshot({
		path: testInfo.outputPath('digest.png'),
		fullPage: true,
	})

	await main.getByRole('tab', { name: 'Unread' }).click()
	await expect(
		main.getByRole('link', { name: 'Open post: Building tools that last' }),
	).toHaveCount(0)
	await expect(main.getByRole('link', { name: /^Open post:/ })).toHaveCount(2)

	await main
		.getByRole('button', {
			name: 'Post options: What keeps a bridge standing?',
		})
		.click()
	await page.getByRole('menuitemcheckbox', { name: 'Add to Favorites' }).click()
	await expect(
		main.getByRole('link', {
			name: 'Open post: What keeps a bridge standing?',
		}),
	).toHaveAccessibleDescription(/In Favorites/i)

	for (const title of [
		'The quiet craft of maintaining software',
		'What keeps a bridge standing?',
	]) {
		await main.getByRole('button', { name: `Post options: ${title}` }).click()
		await page.getByRole('menuitem', { name: 'Mark read' }).click()
	}
	await expect(main.getByText('0 of 3 unread')).toBeVisible()
	await expect(
		main.getByRole('heading', { name: 'All caught up' }),
	).toBeVisible()
	await page.screenshot({ path: testInfo.outputPath('digest-all-read.png') })

	await main.getByRole('tab', { name: 'All' }).click()
	await expect(main.getByRole('link', { name: /^Open post:/ })).toHaveCount(3)
})

test('an unknown Digest shows an unavailable state with a way back', async ({
	page,
}, testInfo) => {
	await digestFixture(page)
	await page.goto('/digests/nope')
	await expect(
		page.getByRole('heading', { level: 2, name: 'Digest unavailable' }),
	).toBeVisible()
	await expect(
		page
			.getByRole('main')
			.getByRole('link', { name: 'Digest history', exact: true }),
	).toHaveAttribute('href', '/digests')
	await page.screenshot({ path: testInfo.outputPath('digest-missing.png') })
})

test('pages outside the reader keep the rail, its count and Add', async ({
	page,
	isMobile,
}) => {
	await digestFixture(page)
	await page.goto('/')
	const nav = page.getByRole('navigation', { name: 'Main navigation' })
	const link = nav.getByRole('link', { name: /^Subscriptions/ })
	await expect(link).toHaveAccessibleName(/^Subscriptions, \d+ unread$/)
	if (isMobile) {
		await nav.locator('[data-mobile-more]').click()
		await page.locator('[data-mobile-bell-menu]').click()
		await expect(page).toHaveURL(/\/notifications$/)
	} else {
		await nav.getByRole('button', { name: /^Notifications/ }).click()
		await page.getByRole('link', { name: 'Digest history' }).click()
		await expect(page).toHaveURL(/\/digests$/)
	}
	await expect(link).toHaveAccessibleName(/^Subscriptions, \d+ unread$/)
	await expect(link).not.toHaveAttribute('aria-current', 'page')
	if (isMobile) {
		await nav.locator('[data-mobile-more]').click()
		await page.getByRole('menuitem', { name: /Add a subscription/ }).click()
	} else {
		await nav.getByRole('button', { name: 'Add a subscription' }).click()
	}
	await expect(
		page.getByRole('textbox', { name: 'Link to subscribe' }),
	).toBeVisible()
	expect(new URL(page.url()).searchParams.has('add')).toBe(false)
})

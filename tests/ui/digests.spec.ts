import { expect, test, type Page } from './test'
import type {
	DigestDetail,
	DigestPost,
	DigestSummary,
} from '../../packages/web/src/lib/api.ts'
import { fixtureOrigin, readerFixture, source } from './fixtures'
import { ANY, inOrder, m, startsWith, whole } from '../copy'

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
async function digestFixture(
	page: Page,
	options: { empty?: boolean; allMuted?: boolean } = {},
) {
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
	if (options.allMuted) Object.assign(detail, { unreadCount: 0, groups: [] })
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
				json: { error: 'digest-not-found' },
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
				return route.fulfill({
					json: { ok: true, postId: item.postId, read: item.read },
				})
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
			.getByRole('complementary', { name: m.subscriptions })
			.getByRole('link', { name: m.notifyFeed.digestHistory }),
	).toHaveCount(0)
	const mobile = (page.viewportSize()?.width ?? 0) < 768
	if (mobile) await page.locator('[data-mobile-bell]').click()
	else await page.locator('[data-feed-bell]').click()
	const feed = mobile
		? page.getByRole('main')
		: page.getByRole('dialog', { name: m.notifyFeed.title })
	const link = feed.getByRole('link', { name: m.notifyFeed.digestHistory })
	await expect(link).toHaveCount(1)
	await expect(link).toBeVisible()
	await page.screenshot({ path: testInfo.outputPath('feed-footer.png') })
	await link.click()
	await expect(page).toHaveURL(/\/digests$/)
	await expect(
		page.getByRole('heading', { level: 1, name: m.digests.history }),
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
	await expect(rows.nth(0)).toContainText(
		`${m.digests.daily} · ${m.postCount(3)}`,
	)
	await expect(rows.nth(1)).toContainText(m.postCount(12))
	await noHorizontalOverflow(page)
	await page.getByRole('button', { name: m.digests.showOlder }).click()
	await expect(rows).toHaveCount(4)
	await expect(rows.nth(2)).toContainText(/7\s*[–-]\s*14 November/)
	await expect(rows.nth(2)).toContainText(
		`${m.digests.weekly} · ${m.postCount(31)}`,
	)
	await expect(
		page.getByRole('button', { name: m.digests.showOlder }),
	).toHaveCount(0)
	await page.screenshot({
		path: testInfo.outputPath('digest-history.png'),
		fullPage: true,
	})

	await page
		.getByRole('link', {
			name: inOrder(m.digests.daily, '19 November'),
		})
		.click()
	await expect(page).toHaveURL(/\/digests\/d19$/)
	await expect(
		page.getByRole('heading', { level: 1, name: m.digests.daily }),
	).toBeVisible()
})

test('empty history explains Digests and links to their settings', async ({
	page,
}, testInfo) => {
	await digestFixture(page, { empty: true })
	await page.goto('/digests')
	await expect(
		page.getByRole('heading', { name: m.digests.emptyTitle }),
	).toBeVisible()
	await expect(
		page.getByRole('link', { name: m.digests.digestSettings }),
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
	await expect(main.getByText(m.digests.unreadOf(2, 3))).toBeVisible()
	await expect(
		main.getByRole('link', { name: m.openPost('Building tools that last') }),
	).toHaveAttribute('href', /source=r_.*&post=tools/)
	await noHorizontalOverflow(page)
	await page.screenshot({
		path: testInfo.outputPath('digest.png'),
		fullPage: true,
	})

	await main.getByRole('tab', { name: m.unread }).click()
	await expect(
		main.getByRole('link', { name: m.openPost('Building tools that last') }),
	).toHaveCount(0)
	await expect(
		main.getByRole('link', { name: startsWith(m.openPost(ANY)) }),
	).toHaveCount(2)

	await main
		.getByRole('button', {
			name: m.postOptions('What keeps a bridge standing?'),
		})
		.click()
	await page.getByRole('menuitemcheckbox', { name: m.addToFavorites }).click()
	await expect(
		main.getByRole('link', {
			name: m.openPost('What keeps a bridge standing?'),
		}),
	).toHaveAccessibleDescription(inOrder(m.inFavorites))

	for (const title of [
		'The quiet craft of maintaining software',
		'What keeps a bridge standing?',
	]) {
		await main.getByRole('button', { name: m.postOptions(title) }).click()
		await page.getByRole('menuitem', { name: m.markRead }).click()
	}
	await expect(main.getByText(m.digests.unreadOf(0, 3))).toBeVisible()
	await expect(
		main.getByRole('heading', { name: m.digests.allReadTitle }),
	).toBeVisible()
	await page.screenshot({ path: testInfo.outputPath('digest-all-read.png') })

	await main.getByRole('tab', { name: m.all }).click()
	await expect(
		main.getByRole('link', { name: startsWith(m.openPost(ANY)) }),
	).toHaveCount(3)
})

test('an unknown Digest shows an unavailable state with a way back', async ({
	page,
}, testInfo) => {
	await digestFixture(page)
	await page.goto('/digests/nope')
	await expect(
		page.getByRole('heading', { level: 2, name: m.digests.missingTitle }),
	).toBeVisible()
	await expect(
		page
			.getByRole('main')
			.getByRole('link', { name: m.notifyFeed.digestHistory, exact: true }),
	).toHaveAttribute('href', '/digests')
	await page.screenshot({ path: testInfo.outputPath('digest-missing.png') })
})

test('pages outside the reader keep the rail, its count and Add', async ({
	page,
	isMobile,
}) => {
	await digestFixture(page)
	await page.goto('/')
	const nav = page.getByRole('navigation', { name: m.mainNavigation })
	const link = nav.getByRole('link', { name: startsWith(m.subscriptions) })
	await expect(link).toHaveAccessibleName(
		whole(m.unreadCount(m.subscriptions, ANY)),
	)
	if (isMobile) {
		await nav.locator('[data-mobile-more]').click()
		await page.locator('[data-mobile-bell-menu]').click()
		await expect(page).toHaveURL(/\/notifications$/)
	} else {
		await nav
			.getByRole('button', { name: startsWith(m.notifyFeed.title) })
			.click()
		await page.getByRole('link', { name: m.notifyFeed.digestHistory }).click()
		await expect(page).toHaveURL(/\/digests$/)
	}
	await expect(link).toHaveAccessibleName(
		whole(m.unreadCount(m.subscriptions, ANY)),
	)
	await expect(link).not.toHaveAttribute('aria-current', 'page')
	if (isMobile) {
		await nav.locator('[data-mobile-more]').click()
		await page.getByRole('menuitem', { name: m.addASubscription }).click()
	} else {
		await nav.getByRole('button', { name: m.addASubscription }).click()
	}
	await expect(
		page.getByRole('textbox', { name: m.linkToSubscribe }),
	).toBeVisible()
	expect(new URL(page.url()).searchParams.has('add')).toBe(false)
})

test('a Digest whose Posts are all muted says so', async ({ page }) => {
	await digestFixture(page, { allMuted: true })
	await page.goto('/digests/d19')
	await expect(page.getByText(m.muting.allMuted)).toBeVisible()
	await expect(page.getByText(m.digests.allMutedDescription)).toBeVisible()
	await expect(page.getByRole('tab')).toHaveCount(0)
})

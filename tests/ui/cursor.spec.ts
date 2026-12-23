import { expect, test, type Page } from '@playwright/test'
import { fixtureOrigin, readerFixture, source, now } from './fixtures'
import { m } from '../copy'

/**
 * Every visible interactive element shows a pointer, and disabled ones
 * not-allowed. Tailwind's preflight resets `button { cursor: default }`; the
 * global base rule in `layout.css` restores it. Text fields keep their cursor.
 */
const interactive = [
	'a[href]',
	'button',
	'summary',
	'select',
	'label[for]',
	'input:is([type=checkbox],[type=radio],[type=range],[type=file],[type=color],[type=submit],[type=button],[type=reset])',
	'[role=button],[role=link],[role=switch],[role=tab],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=option],[role=checkbox],[role=radio]',
].join(',')

async function cursors(page: Page) {
	return page.evaluate((selector) => {
		const describe = (el: Element) =>
			`${el.tagName.toLowerCase()}${el.getAttribute('role') ? `[role=${el.getAttribute('role')}]` : ''} "${(
				el.getAttribute('aria-label') ||
				el.textContent ||
				el.getAttribute('name') ||
				''
			)
				.trim()
				.replace(/\s+/g, ' ')
				.slice(0, 40)}"`
		const seen = new Set<Element>()
		const out: { what: string; disabled: boolean; cursor: string }[] = []
		for (const el of document.querySelectorAll(selector)) {
			if (seen.has(el)) continue
			seen.add(el)
			const box = el.getBoundingClientRect()
			const style = getComputedStyle(el)
			// Skip hidden or visually hidden (screen-reader-only) elements.
			if (box.width < 2 || box.height < 2) continue
			if (style.visibility !== 'visible' || style.display === 'none') continue
			const disabled =
				el.matches(':disabled') ||
				el.getAttribute('aria-disabled') === 'true' ||
				(el.hasAttribute('data-disabled') &&
					el.getAttribute('data-disabled') !== 'false') ||
				!!el.closest('fieldset:disabled')
			out.push({ what: describe(el), disabled, cursor: style.cursor })
		}
		return out
	}, interactive)
}

async function expectCursors(page: Page, label: string) {
	await expect
		.poll(async () => (await cursors(page)).length, { message: label })
		.toBeGreaterThan(0)
	await page.waitForLoadState('networkidle')
	const found = await cursors(page)
	const wrong = found
		.filter((e) => e.cursor !== (e.disabled ? 'not-allowed' : 'pointer'))
		.map(
			(e) =>
				`${e.what} is ${e.cursor}, want ${e.disabled ? 'not-allowed' : 'pointer'}`,
		)
	expect(wrong, `${label}: wrong cursor`).toEqual([])
}

async function digestRoutes(page: Page) {
	const at = (day: number) =>
		new Date(Date.UTC(2026, 10, day, 12)).toISOString()
	const summary = (id: string, day: number) => ({
		digestId: id,
		frequency: 'daily',
		periodStart: at(day - 1),
		periodEnd: at(day),
		createdAt: at(day),
		postCount: 2,
	})
	const post = (postId: string, title: string) => ({
		postId,
		rssLink: source,
		title,
		link: `https://example.com/${postId}`,
		pubDate: '2026-11-18T08:00:00Z',
		content: '',
		contentSnippet: 'A short note.',
		read: false,
	})
	await page.route(
		(url) =>
			url.origin === fixtureOrigin && url.pathname.startsWith('/api/digests'),
		(route) => {
			const path = new URL(route.request().url()).pathname.replace(/^\/api/, '')
			if (path === '/digests')
				return route.fulfill({
					json: {
						ok: true,
						digests: [summary('d19', 19), summary('d18', 18)],
						nextCursor: 'page-2',
					},
				})
			return route.fulfill({
				json: {
					ok: true,
					digest: summary('d19', 19),
					unreadCount: 2,
					groups: [
						{
							source: {
								rssLink: source,
								feedTitle: 'Increment',
								kind: 'posts',
							},
							posts: [post('craft', 'The quiet craft'), post('tools', 'Tools')],
						},
					],
				},
			})
		},
	)
}

const notification = {
	notificationId: 'n-post',
	type: 'new_post',
	createdAt: new Date(+now - 120 * 60000).toISOString(),
	readAt: null,
	post: {
		postId: 'craft',
		title: 'The quiet craft',
		link: 'https://example.com',
	},
	source: { rssLink: source, feedTitle: 'Increment', kind: 'posts' },
} as const

test('reader controls show a pointer', async ({ page }) => {
	await readerFixture(page)
	await page.goto('/')
	await expectCursors(page, 'subscriptions')
	await page.goto(`/?source=${encodeURIComponent(source)}`)
	await expect(page.getByRole('main')).toBeVisible()
	await expectCursors(page, 'source')
	await page.goto(`/?source=${encodeURIComponent(source)}&post=craft`)
	await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
	await expectCursors(page, 'post')
})

test('Topic tree and structure dialog controls show a pointer', async ({
	page,
	isMobile,
}) => {
	await readerFixture(page, {
		topics: {
			topics: [{ id: 'eng', parentId: null, name: 'Engineering', position: 0 }],
			places: { [source]: 'eng' },
		},
	})
	await page.goto(isMobile ? '/?source=subscriptions' : '/?source=topic%3Aeng')
	await expect(
		page.getByRole('button', { name: m.topics.collapse('Engineering') }),
	).toBeVisible()
	await expectCursors(page, 'topic tree')
	await page.getByRole('button', { name: m.sortSources }).first().click()
	await page.getByRole('menuitem', { name: m.topics.organizeItem }).click()
	await expect(page.locator('[data-structure-dialog]')).toBeVisible()
	await expectCursors(page, 'structure dialog')
})

test('settings controls show a pointer, disabled ones not-allowed', async ({
	page,
}) => {
	await readerFixture(page, { emailOff: true, notifying: [source] })
	await page.goto('/settings')
	await expectCursors(page, 'settings general')
	await page.goto('/settings?tab=notifications')
	await expect(
		page.getByRole('heading', {
			level: 2,
			name: m.notify.channels,
			exact: true,
		}),
	).toBeVisible()
	await expectCursors(page, 'settings notifications (email off)')
	const found = await cursors(page)
	expect(
		found.some((e) => e.disabled),
		'the page should include a disabled control',
	).toBe(true)
	// Nothing changed yet: Save and Discard are disabled.
	const saveBar = page.locator('[data-save-bar]:visible')
	await expect(
		saveBar.getByRole('button', { name: m.saveBar.save }),
	).toBeDisabled()
	await page.getByRole('switch', { name: m.notify.digestToggle }).click()
	await expect(
		saveBar.getByRole('button', { name: m.saveBar.save }),
	).toBeEnabled()
	await expectCursors(page, 'settings digest on, unsaved')
	await page.getByRole('link', { name: m.backToSubscriptionList }).click()
	await expect(page.getByRole('dialog')).toBeVisible()
	await expectCursors(page, 'leave dialog')
	await page.getByRole('button', { name: m.saveBar.keepEditing }).click()
	await expect(page.getByRole('dialog')).toHaveCount(0)
	// Turn off all waits for the unsaved change to be saved or discarded.
	await saveBar.getByRole('button', { name: m.saveBar.discard }).click()
	await page.getByRole('button', { name: m.notify.turnOffAllButton }).click()
	await expect(page.getByRole('dialog')).toBeVisible()
	await expectCursors(page, 'turn off all dialog')
})

test('empty library controls show a pointer', async ({ page }) => {
	await readerFixture(page, {
		emptyFeeds: true,
		emptyPosts: true,
		noContent: false,
		returning: true,
	})
	await page.goto('/')
	await expect(
		page.getByRole('heading', { name: m.noSubscriptionsYet, exact: true }),
	).toBeVisible()
	await expectCursors(page, 'empty library')
	await page.goto('/?source=later')
	await expect(
		page.getByRole('heading', { name: m.nothingSavedForLater, exact: true }),
	).toBeVisible()
	await expectCursors(page, 'empty Later')
})

test('the first-run welcome shows a pointer', async ({ page }) => {
	await readerFixture(page, { startEmpty: true })
	await page.goto('/')
	await expect(
		page.getByRole('button', { name: m.onboarding.suggestedNames.posts }),
	).toBeVisible()
	await expectCursors(page, 'first-run welcome')
})

test('notifications panel and digest pages show a pointer', async ({
	page,
}) => {
	await readerFixture(page, { notifications: [notification] })
	await digestRoutes(page)
	await page.goto('/?source=subscriptions')
	if ((page.viewportSize()?.width ?? 0) < 768)
		await page.locator('[data-mobile-bell]').click()
	else await page.locator('[data-feed-bell]').click()
	await expect(page.locator('[data-notification]')).toHaveCount(1)
	await expectCursors(page, 'notifications')
	await page.goto('/digests')
	await expect(page.getByRole('main')).toBeVisible()
	await expectCursors(page, 'digest history')
	await page.goto('/digests/d19')
	await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible()
	await expectCursors(page, 'digest')
})

test('text fields keep their text cursor', async ({ page }) => {
	await readerFixture(page)
	await page.goto('/')
	const search = page
		.getByRole('searchbox')
		.or(page.getByRole('textbox'))
		.first()
	await expect(search).toBeVisible()
	expect(await search.evaluate((el) => getComputedStyle(el).cursor)).toBe(
		'text',
	)
})

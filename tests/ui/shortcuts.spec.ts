import { test, expect, type Page } from '@playwright/test'
import { readerFixture, source } from './fixtures'
import { m, whole } from '../copy'

const sourceUrl = `/?source=${encodeURIComponent(source)}`
const posts = (page: Page) => page.getByRole('region', { name: m.posts })
const postHeading = (page: Page, name: string) =>
	page.locator('article').getByRole('heading', { level: 1, name })

test.describe('on a keyboard-and-mouse device', () => {
	test.beforeEach(({ isMobile }) => {
		test.skip(isMobile, 'Shortcuts are for devices with a fine pointer')
	})

	test('reader keys move through Subscriptions and Posts and act on the open Post', async ({
		page,
	}) => {
		await readerFixture(page)
		await page.goto('/')
		await expect(
			posts(page).getByRole('heading', { level: 1, name: m.newPosts }),
		).toBeVisible()

		await page.keyboard.press('Shift+J')
		await expect(page).toHaveURL(/source=/)
		await expect(
			posts(page).getByRole('heading', { level: 1, name: 'Increment' }),
		).toBeVisible()

		await page.keyboard.press('j')
		await expect(
			postHeading(page, 'The quiet craft of maintaining software'),
		).toBeVisible()
		await page.keyboard.press('j')
		await expect(postHeading(page, 'Building tools that last')).toBeVisible()
		await page.keyboard.press('k')
		await expect(
			postHeading(page, 'The quiet craft of maintaining software'),
		).toBeVisible()

		const read = page.waitForRequest(
			(request) =>
				request.url().includes('/feed/') && request.method() !== 'GET',
		)
		await page.keyboard.press('m')
		await read

		// Keys wait for the last change to finish, like the buttons.
		await expect(
			page.locator('article').getByRole('button', { name: m.favorited }),
		).toBeEnabled()
		const favorite = page.waitForRequest(
			(request) =>
				request.url().includes('/collection') &&
				request.postDataJSON()?.collection === 'favorite',
		)
		await page.keyboard.press('f')
		await favorite

		await page
			.context()
			.route('https://example.com/**', (route) => route.fulfill({ body: '' }))
		const opened = page.context().waitForEvent('page')
		await page.keyboard.press('v')
		expect((await opened).url()).toBe('https://example.com/article')

		await page.keyboard.press('Escape')
		await expect(page).not.toHaveURL(/post=/)
		await expect(
			posts(page).getByRole('heading', { level: 1, name: 'Increment' }),
		).toBeVisible()
		// The Post stays in its Subscription: j goes on to the next one, k back.
		await page.keyboard.press('j')
		await expect(postHeading(page, 'Building tools that last')).toBeVisible()
		await page.keyboard.press('Escape')
		await expect(page).not.toHaveURL(/post=/)

		await page.keyboard.press('Shift+K')
		await expect(page).toHaveURL(/source=/)
		await page.keyboard.press('3')
		await expect(page).toHaveURL(/kind=video/)
	})

	test('two-key sequences go to areas; ?, a and / open their surfaces', async ({
		page,
	}) => {
		await readerFixture(page)
		await page.goto('/')
		await expect(
			posts(page).getByRole('heading', { level: 1, name: m.newPosts }),
		).toBeVisible()
		await page.keyboard.press('g')
		await page.keyboard.press('f')
		await expect(page).toHaveURL(/source=favorite/)
		// A pause after g shows what can follow, and waits for it.
		await page.keyboard.press('g')
		const hint = page.locator('[data-sequence-hint]')
		await expect(hint).toBeVisible()
		await expect(hint.locator('li')).toHaveText([
			whole('n', m.shortcuts.actions['go.newPosts']),
			whole('f', m.shortcuts.actions['go.favorites']),
			whole('l', m.shortcuts.actions['go.later']),
			whole('s', m.shortcuts.actions['go.settings']),
		])
		await page.waitForTimeout(1200)
		await page.keyboard.press('n')
		await expect(hint).toHaveCount(0)
		await expect(
			posts(page).getByRole('heading', { level: 1, name: m.newPosts }),
		).toBeVisible()
		// Escape closes the hint and runs nothing.
		await page.keyboard.press('g')
		await expect(hint).toBeVisible()
		await page.keyboard.press('Escape')
		await expect(hint).toHaveCount(0)
		await page.keyboard.press('g')
		await page.keyboard.press('l')
		await expect(page).toHaveURL(/source=later/)

		await page.keyboard.press('/')
		const search = page.getByPlaceholder(m.searchPosts)
		await expect(search).toBeFocused()
		// Typing in a field never fires shortcuts.
		await page.keyboard.type('gn j')
		await expect(search).toHaveValue('gn j')
		await expect(page).toHaveURL(/source=later/)
		await search.blur()

		await page.keyboard.press('a')
		await expect(
			page.getByRole('dialog', { name: m.addASubscription }),
		).toBeVisible()
		// Keys belong to the open dialog.
		await page.keyboard.press('Escape')
		await expect(
			page.getByRole('dialog', { name: m.addASubscription }),
		).toBeHidden()

		await page.keyboard.press('?')
		const list = page.getByRole('dialog', { name: m.shortcuts.title })
		await expect(list).toBeVisible()
		await page.keyboard.press('Escape')
		await expect(list).toBeHidden()

		await page.keyboard.press('g')
		await page.keyboard.press('s')
		await expect(page).toHaveURL(/\/settings$/)
	})

	test('New posts, Back, Mark all as read and Undo answer to their keys', async ({
		page,
	}) => {
		await readerFixture(page)
		await page.goto(sourceUrl)
		const list = (name: string) =>
			posts(page).getByRole('heading', { level: 1, name })
		await expect(list('Increment')).toBeVisible()
		const back = posts(page).getByRole('link', { name: m.backToNewPosts })
		await back.hover()
		await expect(
			page.locator('[data-tooltip-content]').locator('kbd'),
		).toHaveText(['g', 'n'])
		await page.mouse.move(0, 0)

		// Shift+A marks the list read (no confirmation); Undo has no key by default.
		const markAll = posts(page).getByRole('button', {
			name: m.markAllAsRead,
		})
		await expect(markAll).toHaveAttribute('aria-keyshortcuts', 'Shift+A')
		await expect(markAll).toBeEnabled()
		await page.keyboard.press('Shift+A')
		const toast = page.locator('[data-undo-toast]')
		await expect(toast).toContainText(m.postsMarkedRead(2))
		await expect(page.getByRole('alertdialog')).toHaveCount(0)
		await expect(posts(page).locator('[data-unread-dot]')).toHaveCount(0)
		const undo = toast.getByRole('button', { name: m.undo })
		await expect(undo).not.toHaveAttribute('aria-keyshortcuts', /.+/)
		await undo.click()
		await expect(toast).toHaveCount(0)
		await expect(posts(page).locator('[data-unread-dot]')).toHaveCount(2)

		// g n goes back to New posts, where j opens the first unread Post.
		await page.keyboard.press('g')
		await page.keyboard.press('n')
		await expect(list(m.newPosts)).toBeVisible()
		await page.keyboard.press('j')
		await expect(
			page.locator('article').getByRole('heading', { level: 1 }),
		).toBeVisible()
		await expect(page).toHaveURL(/post=/)
		await expect(
			postHeading(page, 'The quiet craft of maintaining software'),
		).toBeVisible()
		await page.keyboard.press('Escape')
		await expect(page).not.toHaveURL(/post=/)
		await expect(list(m.newPosts)).toBeVisible()
		// The read article left New posts; j goes on from where it was.
		await expect(
			posts(page).getByRole('link', {
				name: m.openPost('The quiet craft of maintaining software'),
			}),
		).toHaveCount(0)
		await page.keyboard.press('j')
		await expect(
			postHeading(page, 'The patient work of building a city'),
		).toBeVisible()
	})

	test('tooltips end with the current key and controls announce it', async ({
		page,
	}) => {
		await readerFixture(page, { shortcuts: { 'post.favorite': 'shift+f' } })
		await page.goto(`${sourceUrl}&post=craft`)
		const favorite = page
			.locator('article')
			.getByRole('button', { name: m.favorited })
		await expect(favorite).toHaveAttribute('aria-keyshortcuts', 'Shift+F')
		await favorite.hover()
		const tip = page.getByText(m.removeFromFavorites)
		await expect(tip).toBeVisible()
		await expect(tip.locator('kbd')).toHaveText([m.shortcuts.keys.shift, 'F'])

		const later = page.getByRole('link', { name: m.later, exact: true })
		await later.hover()
		await expect(
			page.locator('[data-key-hint]:visible', { hasText: m.shortcuts.then }),
		).toContainText('g')
	})

	test('the account menu opens the grouped shortcut list with the current keys', async ({
		page,
	}, info) => {
		await readerFixture(page, { shortcuts: { 'post.next': 'q' } })
		await page.goto('/')
		await page.getByRole('button', { name: m.accountMenu }).click()
		await page.getByRole('menuitem', { name: m.shortcuts.title }).click()
		const list = page.getByRole('dialog', { name: m.shortcuts.title })
		await expect(list).toBeVisible()
		for (const group of [m.shortcuts.groups.move, m.posts, m.help.title])
			await expect(
				list.getByRole('heading', { level: 3, name: group }),
			).toBeVisible()
		await expect(list.locator('[data-shortcut-row="post.next"]')).toContainText(
			'q',
		)
		await expect(list.locator('[data-shortcut-row="kind"]')).toContainText(
			m.shortcuts.range('1', '4'),
		)
		await expect(list.getByText(m.unsubscribe)).toHaveCount(0)
		await page.evaluate(() => document.fonts.ready)
		await page.screenshot({ path: info.outputPath('shortcut-list.png') })

		await list.getByRole('link', { name: m.shortcuts.listDescription }).click()
		await expect(page).toHaveURL(/tab=shortcuts/)
		await expect(
			page.getByRole('tab', { name: m.shortcuts.tab }),
		).toHaveAttribute('aria-selected', 'true')
	})

	test('Settings records a key, refuses one in use, resets a row and resets all', async ({
		page,
	}) => {
		const fixture = await readerFixture(page)
		await page.goto('/settings?tab=shortcuts')
		const refresh = page.locator(
			'[data-shortcut-binding="subscription.refresh"]',
		)
		await expect(refresh).toContainText('r')

		// A key another action uses is refused and named.
		await refresh.click()
		await expect(refresh).toContainText(m.shortcuts.recording)
		await page.keyboard.press('s')
		await expect(page.getByRole('alert')).toHaveText(
			m.shortcuts.conflict('s', m.shortcuts.actions['post.later']),
		)
		expect(fixture.shortcutRequests).toEqual([])

		// Escape cancels.
		await refresh.click()
		await page.keyboard.press('Escape')
		await expect(refresh).not.toContainText(m.shortcuts.recording)

		// A chord saves at once.
		await refresh.click()
		await page.keyboard.press('Shift+R')
		await expect(refresh).toContainText(m.shortcuts.keys.shift)
		await expect(page.getByText(m.shortcuts.changed('r'))).toBeVisible()
		expect(fixture.shortcutRequests).toEqual([
			'PUT /settings/shortcuts/subscription.refresh shift+r',
		])

		// Two keys within a second make a sequence.
		const next = page.locator('[data-shortcut-binding="post.next"]')
		await next.click()
		await page.keyboard.press('q')
		await page.keyboard.press('j')
		await expect(next).toContainText(m.shortcuts.then)
		expect(fixture.shortcuts.custom).toEqual({
			'subscription.refresh': 'shift+r',
			'post.next': 'q j',
		})

		// Row reset applies without confirmation.
		await page
			.getByRole('button', {
				name: m.shortcuts.resetAction(
					m.shortcuts.actions['subscription.refresh'],
					'r',
				),
				exact: true,
			})
			.click()
		await expect(refresh).not.toContainText(m.shortcuts.keys.shift)
		await expect(page.getByRole('dialog')).toHaveCount(0)

		// Reset all is dangerous: it confirms first, with the danger button.
		const resetAll = page
			.getByRole('main')
			.getByRole('button', { name: m.shortcuts.resetAllButton, exact: true })
		await resetAll.click()
		const confirm = page.getByRole('dialog', {
			name: m.shortcuts.resetAllTitle,
		})
		await expect(confirm).toContainText(m.shortcuts.resetAllDescription(1))
		await confirm
			.getByRole('button', { name: m.shortcuts.keepShortcuts })
			.click()
		await expect(confirm).toBeHidden()
		expect(fixture.shortcuts.custom).toEqual({ 'post.next': 'q j' })
		await resetAll.click()
		const danger = confirm.getByRole('button', {
			name: m.shortcuts.resetAllButton,
		})
		await expect(danger).toHaveClass(/bg-danger/)
		await danger.click()
		await expect(confirm).toBeHidden()
		expect(fixture.shortcuts.custom).toEqual({})
		await expect(resetAll).toBeDisabled()
	})

	test("the account's own keys work in the reader and old ones stop", async ({
		page,
	}) => {
		await readerFixture(page, { shortcuts: { 'post.next': 'q' } })
		await page.goto(sourceUrl)
		await expect(
			posts(page).getByRole('heading', { level: 1, name: 'Increment' }),
		).toBeVisible()
		await page.keyboard.press('j')
		await expect(page).not.toHaveURL(/post=/)
		await page.keyboard.press('q')
		await expect(
			postHeading(page, 'The quiet craft of maintaining software'),
		).toBeVisible()
	})
})

test('touch devices show no key hints, no shortcut list and no Shortcuts tab', async ({
	page,
	isMobile,
}, info) => {
	test.skip(!isMobile, 'Touch-only devices')
	await readerFixture(page)
	await page.goto(`${sourceUrl}&post=craft`)
	await expect(page.locator('[data-key-hint]:visible')).toHaveCount(0)
	await page.getByRole('button', { name: m.more, exact: true }).click()
	await expect(
		page.getByRole('menuitem', { name: m.settings, exact: true }),
	).toBeVisible()
	await expect(
		page.getByRole('menuitem', { name: m.shortcuts.title }),
	).toHaveCount(0)
	await page.keyboard.press('Escape')
	await page.keyboard.press('?')
	await expect(
		page.getByRole('dialog', { name: m.shortcuts.title }),
	).toHaveCount(0)
	await page.goto('/settings?tab=shortcuts')
	await expect(page.getByRole('tab', { name: m.general })).toHaveAttribute(
		'aria-selected',
		'true',
	)
	await expect(page.getByRole('tab', { name: m.shortcuts.tab })).toHaveCount(0)
	await page.screenshot({ path: info.outputPath('settings-touch.png') })
})

test(
	'review shortcut surfaces',
	{ tag: '@visual' },
	async ({ page, isMobile }, info) => {
		test.skip(isMobile, 'Shortcut surfaces are desktop only')
		await readerFixture(page, {
			shortcuts: { 'subscription.refresh': 'shift+r', 'post.next': 'q j' },
		})
		await page.goto(`${sourceUrl}&post=craft`)
		await page.evaluate(() => document.fonts.ready)
		await page
			.locator('article')
			.getByRole('button', { name: m.favorited })
			.hover()
		await expect(page.getByText(m.removeFromFavorites)).toBeVisible()
		await page.screenshot({
			path: info.outputPath('tooltip-key.png'),
			animations: 'disabled',
		})
		await page.mouse.move(0, 0)

		await page.goto(sourceUrl)
		await expect(
			posts(page).getByRole('button', { name: m.markAllAsRead }),
		).toBeEnabled()
		await page.keyboard.press('Shift+A')
		await expect(page.locator('[data-undo-toast]')).toBeVisible()
		await page.screenshot({
			path: info.outputPath('undo-toast-key.png'),
			animations: 'disabled',
		})
		await page
			.locator('[data-undo-toast]')
			.getByRole('button', { name: m.undo })
			.click()
		await expect(page.locator('[data-undo-toast]')).toHaveCount(0)

		await page.keyboard.press('?')
		await expect(
			page.getByRole('dialog', { name: m.shortcuts.title }),
		).toBeVisible()
		await page.screenshot({
			path: info.outputPath('shortcut-list.png'),
			animations: 'disabled',
		})
		await page.keyboard.press('Escape')

		await page.goto('/settings?tab=shortcuts')
		await page
			.locator('[data-shortcut-binding="subscription.refresh"]')
			.waitFor()
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true)
		await page.screenshot({
			path: info.outputPath('settings-shortcuts.png'),
			fullPage: true,
			animations: 'disabled',
		})
		await page.locator('[data-shortcut-binding="go.digests"]').click()
		await page.keyboard.press('s')
		await expect(page.getByRole('alert')).toBeVisible()
		await page.screenshot({
			path: info.outputPath('settings-shortcuts-refused.png'),
			animations: 'disabled',
		})
		// DESIGN.md: six Settings tabs must fit a 390px-wide desktop window too.
		await page.setViewportSize({ width: 390, height: 844 })
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true)
		await page.screenshot({
			path: info.outputPath('settings-shortcuts-390.png'),
			animations: 'disabled',
		})
		await page.setViewportSize({ width: 820, height: 900 })
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true)
		await page.screenshot({
			path: info.outputPath('settings-shortcuts-narrow.png'),
			animations: 'disabled',
		})
	},
)

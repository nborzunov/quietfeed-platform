import { expect, test, type Page } from './test'
import { quietSource, readerFixture, source } from './fixtures.ts'
import { inOrder, m, startsWith } from '../copy'

const posts = (page: Page) => page.getByRole('region', { name: m.posts })
const cue = (page: Page) => page.locator('[data-first-post-cue]')
/** The first run's own part of the empty library. */
const suggestions = (page: Page) =>
	page.getByRole('list', { name: m.onboarding.suggestedLabel })

async function subscribe(page: Page, link: string) {
	const dialog = page.getByRole('dialog')
	await dialog.getByRole('textbox', { name: m.linkToSubscribe }).fill(link)
	await dialog.getByRole('button', { name: m.continue, exact: true }).click()
	await dialog.getByRole('button', { name: m.subscribe, exact: true }).click()
	await expect(dialog).toHaveCount(0)
}

/** The empty library's own Add action, not the rail's or the menu's. */
const addFirst = (page: Page) =>
	page
		.locator('.empty-state:visible')
		.getByRole('button', { name: m.addASubscription })

/** The mobile bar and the desktop rail both lead to New posts. */
const openNewPosts = (page: Page) =>
	page
		.getByRole('navigation', { name: m.mainNavigation })
		.getByRole('link', { name: startsWith(m.subscriptions) })
		.click()

test(
	'a new reader goes from sign-in to their first Post',
	{ tag: '@visual' },
	async ({ page }, info) => {
		const options = { startEmpty: true, signedOut: true }
		await readerFixture(page, options)
		await page.route('**/api/auth/sign-in/verify', (route) => {
			options.signedOut = false
			return route.fulfill({
				json: {
					id: 'visual-review',
					email: 'reader@local.test',
					searchEnabled: false,
					searchText: true,
				},
			})
		})
		await page.goto('/sign-in')
		await page
			.getByRole('textbox', { name: m.emailAddress })
			.fill('reader@local.test')
		await page.getByRole('button', { name: m.sendSignInCode }).click()
		await page.getByRole('textbox', { name: m.sixDigitCode }).fill('482913')
		await page.getByRole('button', { name: m.signIn, exact: true }).click()

		await expect(page.locator('.empty-state:visible')).toHaveCount(1)
		await expect(suggestions(page).getByRole('button')).toHaveCount(3)
		await expect(addFirst(page)).toBeInViewport({ ratio: 1 })
		await expect(page.getByRole('dialog')).toHaveCount(0)
		await page.screenshot({ path: info.outputPath('first-run-welcome.png') })

		await addFirst(page).click()
		await subscribe(page, source)
		await expect(
			posts(page).getByRole('heading', { name: /Increment/ }),
		).toBeVisible()
		await expect(posts(page).locator('[data-post-id]')).toHaveCount(3)
		await expect(cue(page)).toContainText(m.onboarding.choosePostTitle)
		await expect(cue(page)).toContainText(m.newPosts)
		await page.screenshot({ path: info.outputPath('first-run-choose.png') })

		await page
			.getByRole('link', { name: m.openPost('Building tools that last') })
			.click()
		await expect(page.locator('article')).toBeVisible()
		await page.getByRole('link', { name: m.backToPosts, exact: true }).click()
		await expect(posts(page).locator('[data-post-id]').first()).toBeVisible()
		await expect(cue(page)).toHaveCount(0)
		await page.reload()
		await expect(posts(page).locator('[data-post-id]').first()).toBeVisible()
		await expect(cue(page)).toHaveCount(0)
	},
)

test(
	'a reader who leaves before opening a Post continues from their Subscription',
	{ tag: '@visual' },
	async ({ page }, info) => {
		await readerFixture(page, { startEmpty: true })
		await page.goto('/')
		await addFirst(page).click()
		await subscribe(page, source)
		await expect(cue(page)).toBeVisible()

		await page.goto('/?source=favorite')
		await expect(
			posts(page).getByRole('heading', { name: m.noFavoritesYet }),
		).toBeVisible()
		await expect(cue(page)).toHaveCount(0)
		await openNewPosts(page)
		await expect(
			posts(page).getByText(m.onboarding.newPostsDescription),
		).toBeVisible()
		await page.screenshot({ path: info.outputPath('first-run-new-posts.png') })
		await posts(page)
			.getByRole('link', { name: m.onboarding.openSubscription('Increment') })
			.click()
		await expect(cue(page)).toBeVisible()

		// Once a Post was opened, an empty New posts is the usual one.
		await page
			.getByRole('link', { name: m.openPost('Building tools that last') })
			.click()
		await expect(page.locator('article')).toBeVisible()
		await page.goto('/')
		await expect(posts(page).getByText(m.allCaughtUpDescription)).toBeVisible()
		await expect(
			posts(page).getByRole('link', {
				name: m.onboarding.openSubscription('Increment'),
			}),
		).toHaveCount(0)
	},
)

test(
	'a first Source without Posts explains what comes next and offers another',
	{ tag: '@visual' },
	async ({ page }, info) => {
		await readerFixture(page, { startEmpty: true })
		await page.goto('/')
		await addFirst(page).click()
		await subscribe(page, quietSource)
		await expect(
			posts(page).getByRole('heading', { name: m.noPostsYet }),
		).toBeVisible()
		await expect(
			posts(page).getByText(m.thisSubscriptionHasNoPostsYet, {
				exact: false,
			}),
		).toBeVisible()
		await expect(cue(page)).toHaveCount(0)
		await page.screenshot({ path: info.outputPath('first-run-no-posts.png') })
		await posts(page)
			.getByRole('button', { name: m.onboarding.addAnotherSource })
			.click()
		await subscribe(page, source)
		await expect(cue(page)).toBeVisible()
		// New posts leads to the Source that has something to open.
		await openNewPosts(page)
		await expect(
			posts(page).getByRole('link', {
				name: m.onboarding.openSubscription('Increment'),
			}),
		).toBeVisible()
	},
)

test(
	'a reader without a link starts from a suggested Source',
	{ tag: '@visual' },
	async ({ page }, info) => {
		await readerFixture(page, { startEmpty: true })
		let asked = ''
		await page.route('**/api/feed/preview', (route) => {
			asked = route.request().postDataJSON().rawRssLink
			return route.fulfill({
				json: {
					ok: true,
					rssLink: source,
					feedTitle: m.onboarding.suggestedNames.posts,
					kind: 'posts',
					posts: ['One', 'Two', 'Three'].map((title) => ({
						postId: title,
						title,
						link: 'https://example.com',
						pubDate: '2026-11-18',
						contentSnippet: title,
					})),
				},
			})
		})
		await page.goto('/')
		const pick = suggestions(page).getByRole('button', {
			name: m.onboarding.suggestedNames.posts,
		})
		await pick.click()
		const dialog = page.getByRole('dialog')
		const found = dialog.getByRole('heading', {
			name: m.onboarding.suggestedNames.posts,
		})
		// No field focus: on a phone it would open the keyboard over the Source.
		await expect(found).toBeFocused()
		expect(asked).toBe('https://www.quantamagazine.org/feed')
		await expect(
			dialog.getByRole('button', { name: m.subscribe, exact: true }),
		).toBeInViewport({ ratio: 1 })
		await page.screenshot({ path: info.outputPath('first-run-suggested.png') })
		// Nothing was typed, so closing doesn't ask.
		await page.keyboard.press('Escape')
		await expect(page.getByRole('dialog')).toHaveCount(0)
		await pick.click()
		await dialog.getByRole('button', { name: m.subscribe, exact: true }).click()
		await expect(dialog).toHaveCount(0)
		await expect(cue(page)).toBeVisible()
	},
)

test('picking a suggested Source moves focus into the dialog before it is found', async ({
	page,
}) => {
	await readerFixture(page, { startEmpty: true })
	let checks = 0
	await page.route('**/api/feed/preview', (route) => {
		checks++
		return route.fulfill({
			status: 503,
			json: { error: 'unavailable' },
		})
	})
	await page.goto('/')
	await suggestions(page)
		.getByRole('button', { name: m.onboarding.suggestedNames.video })
		.press('Enter')
	const dialog = page.getByRole('dialog')
	await expect(dialog.getByRole('alert')).toBeVisible()
	expect(
		await dialog.evaluate((node) => node.contains(document.activeElement)),
	).toBe(true)
	// Enter again neither closes the dialog nor asks a second time.
	await page.keyboard.press('Enter')
	await expect(dialog).toBeVisible()
	expect(checks).toBe(1)
})

test('Escape while a Subscription is being saved keeps the dialog on screen', async ({
	page,
}) => {
	await readerFixture(page, { startEmpty: true })
	let save = () => {}
	const saved = new Promise<void>((resolve) => (save = resolve))
	await page.route('**/api/feed', async (route) => {
		if (route.request().method() === 'POST') await saved
		return route.fallback()
	})
	await page.goto('/')
	await addFirst(page).click()
	const dialog = page.getByRole('dialog')
	await dialog.getByRole('textbox', { name: m.linkToSubscribe }).fill(source)
	await page.keyboard.press('Enter')
	await dialog.getByRole('button', { name: m.subscribe, exact: true }).click()
	// Counts every time the dialog starts to close, even if it opens again.
	await dialog.evaluate((node) => {
		node.ownerDocument.body.dataset.closes = '0'
		const count = () => {
			if (document.querySelector('[role="dialog"][data-state="open"]')) return
			document.body.dataset.closes = '1'
		}
		new MutationObserver(count).observe(document.body, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: ['data-state'],
		})
	})
	await page.keyboard.press('Escape')
	await page.waitForTimeout(300)
	await expect(page.locator('body')).toHaveAttribute('data-closes', '0')
	await expect(dialog).toBeVisible()
	save()
	await expect(dialog).toHaveCount(0)
	await expect(cue(page)).toBeVisible()
})

test('a reader with a library sees no first-run guidance', async ({ page }) => {
	const options = { emptyFeeds: false }
	await readerFixture(page, options)
	await page.goto(`/?source=${encodeURIComponent(source)}`)
	await expect(posts(page).locator('[data-post-id]')).toHaveCount(3)
	await expect(cue(page)).toHaveCount(0)
	await page
		.getByRole('link', { name: m.openPost('Building tools that last') })
		.click()
	await expect(page.locator('article')).toBeVisible()
	// Removing every Subscription later doesn't bring the first run back.
	options.emptyFeeds = true
	await page.goto('/')
	await expect(addFirst(page)).toBeVisible()
	await expect(suggestions(page)).toHaveCount(0)
})

async function openHelp(page: Page, isMobile: boolean) {
	await page
		.getByRole('navigation', { name: m.mainNavigation })
		.getByRole('button', {
			name: isMobile ? startsWith(m.more) : m.accountMenu,
		})
		.click()
	await page.getByRole('menuitem', { name: m.help.title, exact: true }).click()
	await expect(
		page.getByRole('heading', { name: m.help.title, level: 1 }),
	).toBeVisible()
}

test(
	'Help opens the docs, and Getting started leads back into the Add flow',
	{ tag: '@visual' },
	async ({ page, isMobile }, info) => {
		await readerFixture(page, { startEmpty: true })
		await page.goto('/')
		await addFirst(page).click()
		await subscribe(page, quietSource)
		await openHelp(page, isMobile)
		const main = page.getByRole('main')
		await expect(main.getByRole('listitem')).toHaveCount(10)
		await page.screenshot({ path: info.outputPath('help.png') })

		await main
			.getByRole('link', {
				name: startsWith(m.help.guides['getting-started'].title),
			})
			.click()
		await expect(page).toHaveURL(/\/help\/getting-started$/)
		await expect(page).toHaveTitle(
			inOrder(m.help.guides['getting-started'].title),
		)
		await expect(
			main.getByRole('heading', {
				name: m.onboarding.gettingStarted,
				level: 1,
			}),
		).toBeVisible()
		await expect(main).toContainText(m.newPosts)
		await page.screenshot({
			path: info.outputPath('help-getting-started.png'),
		})
		await main.getByRole('link', { name: m.addASubscription }).click()
		await subscribe(page, source)
		await expect(cue(page)).toBeVisible()
	},
)

for (const [guide, text] of [
	[m.help.guides['favorites-and-later'].title, 'heart'],
	[m.help.guides.topics.title, m.topics.structureTitle],
	[m.help.guides.notify.title, 'bell'],
	[m.help.guides.digests.title, m.notify.digestToggle],
])
	test(`Help explains ${guide}`, async ({ page, isMobile }) => {
		await readerFixture(page)
		await page.goto('/')
		await openHelp(page, isMobile)
		const main = page.getByRole('main')
		await main.getByRole('link', { name: new RegExp(`^${guide}`) }).click()
		await expect(
			main.getByRole('heading', { name: guide, level: 1 }),
		).toBeVisible()
		await expect(main).toContainText(text)
		await main.getByRole('link', { name: m.help.backToHelp }).click()
		await expect(
			main.getByRole('heading', { name: m.help.title, level: 1 }),
		).toBeVisible()
	})

test(
	'the shortcuts guide lists the keys the reader has now',
	{ tag: '@visual' },
	async ({ page, isMobile }, info) => {
		await readerFixture(page, { shortcuts: { 'post.next': 'x' } })
		await page.goto('/help/shortcuts')
		const main = page.getByRole('main')
		await expect(
			main.getByRole('heading', { name: m.shortcuts.title, level: 1 }),
		).toBeVisible()
		if (isMobile) {
			await expect(main).toContainText(m.help.shortcutsNeedKeyboard)
			await expect(main.locator('[data-shortcut-row]')).toHaveCount(0)
		} else
			await expect(
				main.locator('[data-shortcut-row="post.next"]'),
			).toContainText('x')
		await page.screenshot({ path: info.outputPath('help-shortcuts.png') })
	},
)

test(
	'Help lists every integration, with a page about its limits',
	{ tag: '@visual' },
	async ({ page }, info) => {
		const { title, back, headings, pages } = m.help.integrations
		await readerFixture(page, { signedOut: true })
		await page.goto('/help')
		const main = page.getByRole('main')
		await main.getByRole('link', { name: startsWith(title) }).click()
		for (const platform of Object.values(pages)) {
			await main.getByRole('link', { name: startsWith(platform.title) }).click()
			await expect(
				main.getByRole('heading', { name: platform.title, level: 1 }),
			).toBeVisible()
			await expect(
				main.getByRole('heading', { name: headings.limits }),
			).toBeVisible()
			await expect(main).toContainText(platform.limits[0])
			if (platform === pages.telegram)
				await page.screenshot({
					path: info.outputPath('integration.png'),
					fullPage: true,
				})
			await main.getByRole('link', { name: back }).click()
			await expect(
				main.getByRole('heading', { name: title, level: 1 }),
			).toBeVisible()
		}
		await page.screenshot({
			path: info.outputPath('integrations.png'),
			fullPage: true,
		})
		await page.goto('/help/integrations/nothing-here')
		await expect(
			page.getByRole('heading', { name: m.errors.pageNotFoundTitle }),
		).toBeVisible()
	},
)

test('the docs open signed out, and an unknown guide is a missing page', async ({
	page,
}) => {
	await readerFixture(page, { signedOut: true })
	await page.goto('/help/getting-started')
	const main = page.getByRole('main')
	await expect(
		main.getByRole('heading', { name: m.onboarding.gettingStarted, level: 1 }),
	).toBeVisible()
	await expect(
		main.getByRole('link', { name: m.addASubscription }),
	).toHaveCount(0)
	await expect(
		page.getByRole('navigation', { name: m.mainNavigation }),
	).toHaveCount(0)
	await page.goto('/help/nothing-here')
	await expect(
		page.getByRole('heading', { name: m.errors.pageNotFoundTitle }),
	).toBeVisible()
})

test('Back returns to where a guide was scrolled', async ({ page }) => {
	await page.setViewportSize({ width: 800, height: 420 })
	await readerFixture(page)
	await page.goto('/help/getting-started')
	const viewport = page.locator('[data-shell-viewport]')
	await expect(page.getByRole('main')).toBeVisible()
	await viewport.evaluate((node) => node.scrollTo(0, 200))
	await expect.poll(() => viewport.evaluate((node) => node.scrollTop)).toBe(200)
	await page
		.getByRole('navigation', { name: m.mainNavigation })
		.getByRole('link', { name: m.favorites })
		.click()
	await expect(page).toHaveURL(/source=favorite/)
	await page.goBack()
	await expect.poll(() => viewport.evaluate((node) => node.scrollTop)).toBe(200)
})

test('Back returns to where the integration pages were scrolled', async ({
	page,
}) => {
	await page.setViewportSize({ width: 800, height: 420 })
	await readerFixture(page)
	const viewport = page.locator('[data-shell-viewport]')
	const scrolled = () => viewport.evaluate((node) => node.scrollTop)
	const main = page.getByRole('main')
	const { title, pages } = m.help.integrations
	await page.goto('/help/integrations')
	await expect(
		main.getByRole('heading', { name: title, level: 1 }),
	).toBeVisible()
	const telegram = main.getByRole('link', {
		name: startsWith(pages.telegram.title),
	})
	await telegram.scrollIntoViewIfNeeded()
	const place = await scrolled()
	expect(place).toBeGreaterThan(0)
	await telegram.click()
	await expect(
		main.getByRole('heading', { name: pages.telegram.title, level: 1 }),
	).toBeVisible()
	await viewport.evaluate((node) => node.scrollTo(0, 150))
	await expect.poll(scrolled).toBe(150)
	await page
		.getByRole('navigation', { name: m.mainNavigation })
		.getByRole('link', { name: m.favorites })
		.click()
	await expect(page).toHaveURL(/source=favorite/)
	await page.goBack()
	await expect.poll(scrolled).toBe(150)
	await page.goBack()
	await expect(
		main.getByRole('heading', { name: title, level: 1 }),
	).toBeVisible()
	await expect.poll(scrolled).toBe(place)
})

test('an empty Kind tab is not a first run', async ({ page }) => {
	await readerFixture(page, { startEmpty: true })
	await page.goto('/')
	await addFirst(page).click()
	await subscribe(page, source)
	// A device without progress, like any established reader's.
	await page.evaluate(() => localStorage.clear())
	await page.goto('/?source=subscriptions')
	await page.getByRole('tab', { name: startsWith(m.podcast) }).click()
	await expect(
		page.getByRole('heading', { name: m.noPodcastSubscriptions }),
	).toBeVisible()
	await expect(suggestions(page)).toHaveCount(0)
})

test('the cue never calls a Post published after subscribing an old one', async ({
	page,
}) => {
	const fixture = await readerFixture(page, { startEmpty: true })
	await page.goto('/')
	await addFirst(page).click()
	await subscribe(page, quietSource)
	fixture.publish(quietSource, 'The first quiet note')
	await page.reload()
	await expect(
		page.getByRole('link', { name: m.openPost('The first quiet note') }),
	).toBeVisible()
	await expect(cue(page)).toContainText(m.onboarding.choosePostTitle)
	await expect(cue(page)).toContainText(m.onboarding.choosePostDescription)
})

test('unsubscribing before opening a Post starts the first run again', async ({
	page,
}) => {
	await readerFixture(page, { startEmpty: true })
	await page.goto('/')
	await addFirst(page).click()
	await subscribe(page, source)
	await posts(page)
		.getByRole('button', { name: m.unsubscribeSource('Increment') })
		.click()
	await page.getByRole('menuitem', { name: m.unsubscribe, exact: true }).click()
	await page
		.getByRole('dialog')
		.getByRole('button', { name: m.unsubscribe, exact: true })
		.click()
	await expect(addFirst(page)).toBeVisible()
	await expect(suggestions(page)).toBeVisible()
})

test('the shortcuts guide offers Change shortcuts only where Settings has them', async ({
	page,
	isMobile,
}) => {
	await readerFixture(page)
	await page.goto('/help/shortcuts')
	await expect(
		page.getByRole('heading', { name: m.help.yourShortcuts }),
	).toBeVisible()
	await expect(
		page.getByRole('link', { name: m.help.guides.shortcuts.action }),
	).toHaveCount(isMobile ? 0 : 1)
})

test('marking a new Post read does not make the cue call it an old one', async ({
	page,
}) => {
	const fixture = await readerFixture(page, { startEmpty: true })
	await page.goto('/')
	await addFirst(page).click()
	await subscribe(page, quietSource)
	fixture.publish(quietSource, 'The first quiet note')
	await page.reload()
	await expect(cue(page)).toBeVisible()
	const markAll = posts(page).getByRole('button', { name: m.markAllAsRead })
	await markAll.click()
	await expect(markAll).toBeDisabled()
	await expect(page.locator('[data-undo-announcement]')).not.toBeEmpty()
	await expect(cue(page)).toBeVisible()
	await page.reload()
	await expect(cue(page)).toContainText(m.onboarding.choosePostTitle)
	await expect(cue(page)).toContainText(m.onboarding.choosePostDescription)
})

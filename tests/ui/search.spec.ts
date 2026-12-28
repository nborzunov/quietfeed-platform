import { test, expect, type Page } from './test'
import { readerFixture, source } from './fixtures'
import { m, startsWith } from '../copy'
import { paste } from './clipboard'

const field = (page: Page) => page.locator('input[data-global-search]')
const results = (page: Page) =>
	page.getByRole('list', { name: m.search.results }).locator('[data-post-id]')
const result = (page: Page, postId: string) =>
	page
		.getByRole('list', { name: m.search.results })
		.locator(`[data-post-id="${postId}"]`)
const article = (page: Page) => page.locator('article[data-reader]')
const rail = (page: Page) =>
	page.getByRole('navigation', { name: m.mainNavigation })

/** Answers the next searches with a failure, until the returned function is called. */
async function failSearch(
	page: Page,
	answer: { status: number; json: { error: string } },
	only: (body: { cursor?: string }) => boolean = () => true,
) {
	let failing = true
	await page.route('**/api/search/posts', (route) =>
		failing && only(route.request().postDataJSON())
			? route.fulfill(answer)
			: route.fallback(),
	)
	return () => {
		failing = false
	}
}

test('search opens from the navigation, marks what matched and keeps the address', async ({
	page,
}) => {
	const { searches } = await readerFixture(page, { search: true })
	await page.goto('/notifications')
	const link = rail(page).getByRole('link', { name: m.search.nav })
	// The overlay leads to the page where there is room for one; the link always does.
	await page.goto((await link.getAttribute('href'))!)
	await expect(
		page.getByRole('heading', { name: m.search.nav, level: 1 }),
	).toBeVisible()
	await expect(page.getByText(m.search.intro)).toBeVisible()
	await expect(field(page)).toBeFocused()
	await expect(
		rail(page).getByRole('link', { name: m.search.nav }),
	).toHaveAttribute('aria-current', 'page')

	await page.keyboard.type('bridge standing', { delay: 20 })
	await expect(results(page)).toHaveCount(1)
	await expect(result(page, 'bridges').locator('mark')).toHaveText([
		'bridge',
		'standing',
	])
	await expect(page.getByText(m.search.count(1))).toBeVisible()
	await expect(page).toHaveURL('/search?q=bridge+standing')
	// One search for the finished words, not one per letter.
	expect(searches.length).toBeLessThan(4)

	await page.reload()
	await expect(field(page)).toHaveValue('bridge standing')
	await expect(results(page)).toHaveCount(1)
	await page.getByRole('button', { name: m.search.clear }).click()
	await expect(field(page)).toBeFocused()
	await expect(page).toHaveURL('/search')
	await expect(page.getByText(m.search.intro)).toBeVisible()
})

test('Kind, Source and order narrow and sort the results', async ({ page }) => {
	await readerFixture(page, { search: true })
	await page.goto('/search?q=rhythm')
	await expect(results(page)).toHaveCount(6)

	await page.getByRole('tab', { name: m.posts, exact: true }).click()
	await expect(results(page)).toHaveCount(4)
	await page.getByRole('button', { name: startsWith(m.source) }).click()
	// Only Sources of the chosen Kind are offered.
	await expect(page.getByRole('menuitemradio')).toHaveText([
		m.allSources,
		'Increment',
		'Works in Progress',
	])
	await page.getByRole('menuitemradio', { name: 'Increment' }).click()
	await expect(results(page)).toHaveCount(3)
	await page.getByRole('button', { name: startsWith(m.search.order) }).click()
	await page.getByRole('menuitemradio', { name: m.search.oldest }).click()
	await expect(results(page).first()).toHaveAttribute('data-post-id', 'room')
	await expect(page).toHaveURL(/kind=posts&source=r_\w+&sort=oldest/)

	await page.reload()
	await expect(results(page)).toHaveCount(3)
	// Another Kind lets go of the Source; no results then offer to clear the filters.
	await page.getByRole('tab', { name: m.podcast, exact: true }).click()
	await expect(results(page)).toHaveCount(1)
	await field(page).fill('bridge')
	await expect(
		page.getByRole('heading', { name: m.search.nothing('bridge') }),
	).toBeVisible()
	await expect(page.getByText(m.search.filtersHide)).toBeVisible()
	await page.getByRole('button', { name: m.clearFilters }).click()
	await expect(result(page, 'bridges')).toBeVisible()

	await page.goto('/search?q=rhythm&kind=books&sort=random&source=r_nothing')
	await expect(results(page)).toHaveCount(6)
	await expect(
		page.getByRole('tab', { name: m.all, exact: true }),
	).toHaveAttribute('data-state', 'active')
})

test('Back goes from the Post to the results to where the reader started', async ({
	page,
}) => {
	await readerFixture(page, { search: true })
	await page.goto('/digests')
	await expect(page.locator('main')).toBeVisible()
	await page.evaluate(() => {
		const link = Object.assign(document.createElement('a'), {
			href: '/search?q=rhythm',
			textContent: 'go',
		})
		document.querySelector('main')!.prepend(link)
		link.click()
	})
	await expect(results(page)).toHaveCount(6)
	await result(page, 'craft').getByRole('link').click()
	await expect(
		article(page).getByRole('heading', {
			name: 'The quiet craft of maintaining software',
		}),
	).toBeVisible()
	await page.keyboard.press('j')
	await expect(article(page).getByRole('heading', { level: 1 })).not.toHaveText(
		'The quiet craft of maintaining software',
	)
	await page.reload()
	await expect(article(page)).toBeVisible()
	await page.goBack()
	await expect(article(page)).toHaveCount(0)
	await expect(results(page)).toHaveCount(6)
	await expect(page).toHaveURL('/search?q=rhythm')
	await page.goBack()
	await expect(page).toHaveURL('/digests')
})

test('an order chosen before Back is not taken to the search before', async ({
	page,
}) => {
	test.skip(!wide(page), 'On a phone the Post covers the results')
	await readerFixture(page, { search: true })
	await page.goto('/search?q=rhythm')
	await result(page, 'craft').getByRole('link').click()
	await expect(article(page)).toBeVisible()
	// Before the search: hovering a result already loads its Post.
	let load = () => {}
	const loading = new Promise<void>((resolve) => (load = resolve))
	await page.route(
		(url) => url.pathname === '/api/feed/post',
		async (route) => {
			await loading
			await route.fallback()
		},
	)
	await field(page).fill('bridge')
	await expect(result(page, 'bridges')).toBeVisible()
	await expect(page).toHaveURL(/q=bridge/)
	await result(page, 'bridges').getByRole('link').click()
	await page.getByRole('button', { name: startsWith(m.search.order) }).click()
	await page.getByRole('menuitemradio', { name: m.search.newest }).click()
	// The chosen Post is still loading, so the order waits.
	await expect(page).toHaveURL('/search?q=bridge&post=craft')
	await page.goBack()
	load()
	await expect(field(page)).toHaveValue('rhythm')
	await expect(results(page)).toHaveCount(6)
	await expect(page).toHaveURL('/search?q=rhythm')
	await expect(
		page.getByRole('button', { name: startsWith(m.search.order) }),
	).toContainText(m.search.best)
})

test('an article is read on leaving it and stays listed', async ({ page }) => {
	await readerFixture(page, { search: true })
	await page.goto('/search?q=rhythm')
	const badge = rail(page).getByRole('link', {
		name: startsWith(m.subscriptions),
	})
	await expect(badge).toHaveAccessibleName(m.unreadCount(m.subscriptions, 4))
	await expect(result(page, 'craft').locator('[data-unread-dot]')).toBeVisible()
	await result(page, 'craft').getByRole('link').click()
	await article(page)
		.getByRole('link', { name: m.search.backToResults })
		.click()
	await expect(article(page)).toHaveCount(0)
	await expect(result(page, 'craft')).toBeVisible()
	await expect(result(page, 'craft').locator('[data-unread-dot]')).toHaveCount(
		0,
	)
	await expect(badge).toHaveAccessibleName(m.unreadCount(m.subscriptions, 3))
	// The row the reader came from is where the keyboard continues.
	await expect(result(page, 'craft').getByRole('link')).toBeFocused()
	await expect(page).toHaveURL('/search?q=rhythm')
})

test('Favorite in the open Post shows on its result', async ({ page }) => {
	await readerFixture(page, { search: true })
	await page.goto('/search?q=rhythm&post=room')
	await expect(article(page)).toBeVisible()
	await page.keyboard.press('f')
	await page.keyboard.press('Escape')
	await expect(article(page)).toHaveCount(0)
	await expect(result(page, 'room').getByLabel(m.inFavoritesMark)).toBeVisible()
})

test('nothing found, similar words and an outage each say so', async ({
	page,
}) => {
	await readerFixture(page, { search: true })
	await page.goto('/search?q=zzzz')
	await expect(
		page.getByRole('heading', { name: m.search.nothing('zzzz') }),
	).toBeVisible()
	await expect(page.getByText(m.search.nothingTip)).toBeVisible()

	await field(page).fill('brigde')
	await expect(page.getByText(m.search.approximate('brigde'))).toBeVisible()
	await expect(result(page, 'bridges')).toBeVisible()

	const recover = await failSearch(page, {
		status: 503,
		json: { error: 'search-unavailable' },
	})
	await field(page).fill('craft')
	await expect(
		page.getByRole('heading', { name: m.search.downTitle }),
	).toBeVisible()
	await expect(page.getByText(m.search.downDescription)).toBeVisible()
	recover()
	await page.getByRole('button', { name: m.retry }).click()
	await expect(result(page, 'craft')).toBeVisible()
})

test('skeletons show before the first answer; later the earlier results stay', async ({
	page,
}) => {
	await readerFixture(page, { search: true })
	let release = () => {}
	let hold = new Promise<void>((resolve) => (release = resolve))
	await page.route('**/api/search/posts', async (route) => {
		await hold
		await route.fallback()
	})
	await page.goto('/search?q=rhythm')
	await expect(page.getByText(m.search.searching)).toBeAttached()
	release()
	await expect(results(page)).toHaveCount(6)

	hold = new Promise((resolve) => (release = resolve))
	const asked = page.waitForRequest('**/api/search/posts')
	await field(page).fill('bridge')
	await asked
	await expect(results(page)).toHaveCount(6)
	release()
	await expect(results(page)).toHaveCount(1)
})

test('scrolling loads every page; a failed one keeps the results and tries again', async ({
	page,
}) => {
	await readerFixture(page, { search: true, extraPosts: 60, pageSize: 25 })
	const recover = await failSearch(
		page,
		{ status: 500, json: { error: 'internal' } },
		(body) => body.cursor === '50',
	)
	await page.goto('/search?q=rhythm')
	await expect(page.getByText(m.search.count(66))).toBeVisible()
	for (const count of [25, 50]) {
		await expect(results(page)).toHaveCount(count)
		await results(page).last().scrollIntoViewIfNeeded()
	}
	await expect(page.getByText(m.morePostsFailed)).toBeVisible()
	await expect(results(page)).toHaveCount(50)
	recover()
	await page.getByRole('button', { name: m.retry }).click()
	await expect(results(page)).toHaveCount(66)

	// Back from a Post returns to where the results were.
	const row = results(page).nth(60)
	await row.scrollIntoViewIfNeeded()
	await row.getByRole('link').click()
	await expect(article(page)).toBeVisible()
	await page.goBack()
	await expect(row).toBeInViewport()
})

test('markup in a Post’s text stays text', async ({ page }) => {
	await readerFixture(page, { search: true })
	await page.route('**/api/search/posts', async (route) => {
		const response = {
			ok: true,
			results: [
				{
					post: {
						postId: 'craft',
						rssLink: source,
						title: 'x',
						link: 'https://example.com/a',
						pubDate: '',
						contentSnippet: '',
						read: true,
						canSubscribe: false,
						subscribed: true,
					},
					title: [
						{ text: '<b>bold</b> & <img src=x onerror=alert(1)>', hit: true },
					],
					excerpt: [{ text: '<script>alert(1)</script>', hit: false }],
				},
			],
			nextCursor: null,
			count: 1,
			approximate: false,
		}
		await route.fulfill({ json: response })
	})
	await page.goto('/search?q=x')
	await expect(result(page, 'craft').locator('mark')).toHaveText(
		'<b>bold</b> & <img src=x onerror=alert(1)>',
	)
	await expect(result(page, 'craft').locator('b, img, script')).toHaveCount(0)
})

test('pasting into the field searches like typing', async ({ page }) => {
	await readerFixture(page, { search: true })
	await page.goto('/search')
	await expect(field(page)).toBeFocused()
	await paste(page, 'bridge\n')
	await expect(result(page, 'bridges')).toBeVisible()
})

test('a title filter without matches leads to global search with the same words', async ({
	page,
}) => {
	await readerFixture(page, { search: true })
	await page.goto('/')
	const list = page.getByRole('region', { name: m.posts })
	await list.getByRole('searchbox', { name: m.filterByTitle }).fill('tools')
	await expect(
		list.getByRole('heading', { name: m.search.noTitlesInNewPosts }),
	).toBeVisible()
	await expect(list.getByText(m.search.maybeReadOrText)).toBeVisible()
	await list.getByRole('link', { name: m.search.carryOver('tools') }).click()
	await expect(page).toHaveURL('/search?q=tools')
	await expect(results(page).first()).toHaveAttribute('data-post-id', 'tools')

	// With matches, the same step is the list's last row.
	await page.goto(`/?source=${encodeURIComponent(source)}`)
	await list.getByRole('searchbox', { name: m.filterByTitle }).fill('craft')
	await expect(
		list
			.getByRole('listitem')
			.last()
			.getByRole('link', {
				name: m.search.carryOver('craft'),
			}),
	).toBeVisible()
	await page.goto('/?source=subscriptions')
	const column = page.getByRole('complementary', { name: m.subscriptions })
	await column
		.getByRole('searchbox', { name: m.filterSubscriptions })
		.fill('increment')
	await expect(
		column.getByRole('link', { name: m.search.carryOver('increment') }),
	).toBeVisible()
	await column
		.getByRole('searchbox', { name: m.filterSubscriptions })
		.fill('nothing')
	await expect(
		column.getByRole('link', { name: m.search.carryOver('nothing') }),
	).toHaveCount(1)
})

test('Settings limits search to titles, and the search page says so', async ({
	page,
}) => {
	const { searches } = await readerFixture(page, { search: true })
	const toggle = page.getByRole('switch', { name: m.search.setting })
	await page.goto('/settings')
	await expect(toggle).toBeChecked()

	// A failed save keeps the draft.
	let failing = true
	await page.route('**/api/settings/search', (route) =>
		failing
			? route.fulfill({ status: 503, json: { error: 'unavailable' } })
			: route.fallback(),
	)
	await toggle.click()
	const saveBar = page.locator('[data-save-bar]:visible')
	const save = saveBar.getByRole('button', { name: m.saveBar.save })
	await save.click()
	await expect(saveBar).toContainText(m.errors.unavailable)
	await expect(toggle).not.toBeChecked()
	failing = false
	await save.click()
	await expect(saveBar).not.toContainText(m.saveBar.unsaved)
	await page.reload()
	await expect(toggle).not.toBeChecked()

	await page.goto('/search')
	await expect(page.getByText(m.search.introTitles)).toBeVisible()
	await field(page).fill('rhythm')
	await expect(
		page.getByRole('heading', { name: m.search.nothingInTitles('rhythm') }),
	).toBeVisible()
	await expect(
		page.getByText(m.search.titlesOnly).getByRole('link', { name: m.settings }),
	).toHaveAttribute('href', '/settings')
	await field(page).fill('bridge')
	await expect(result(page, 'bridges')).toBeVisible()
	await expect(page.locator('[data-result-excerpt]')).toHaveCount(0)
	expect(searches.length).toBeGreaterThan(0)
})

test('with global search off nothing mentions it and its page leads home', async ({
	page,
}) => {
	const { searches } = await readerFixture(page)
	await page.goto('/search?q=bridge')
	await expect(page).toHaveURL('/')
	await expect(rail(page)).toBeVisible()
	await expect(page.locator('[data-search-link]')).toHaveCount(0)
	const list = page.getByRole('region', { name: m.posts })
	await list.getByRole('searchbox', { name: m.filterByTitle }).fill('tools')
	await expect(
		list.getByRole('heading', { name: m.noMatchingPosts }),
	).toBeVisible()
	await expect(page.locator('[data-carry-over]')).toHaveCount(0)
	await page.keyboard.press('Control+k')
	await expect(page.getByRole('dialog')).toHaveCount(0)
	await page.goto('/settings')
	await expect(page.getByRole('tab', { name: m.general })).toBeVisible()
	await expect(
		page.getByRole('switch', { name: m.search.setting }),
	).toHaveCount(0)
	expect(searches).toEqual([])
})

test('nothing on the search page overflows', async ({ page }) => {
	await readerFixture(page, { search: true })
	const overflow = () =>
		page.evaluate(
			() =>
				document.documentElement.scrollWidth -
				document.documentElement.clientWidth,
		)
	await page.goto(`/search?q=${'zzzz'.repeat(60)}`)
	await expect(page.getByRole('heading', { level: 2 })).toBeVisible()
	expect(await overflow()).toBeLessThanOrEqual(0)
	await page.setViewportSize({ width: 320, height: 640 })
	await page.goto('/search?q=rhythm')
	await expect(results(page)).toHaveCount(6)
	expect(await overflow()).toBeLessThanOrEqual(0)
	// Five destinations, none cut off.
	for (const label of await rail(page).locator('a > span').all())
		expect(
			await label.evaluate((node) => node.scrollWidth - node.clientWidth),
		).toBeLessThanOrEqual(0)
})

test('review the search page @visual', async ({ page }, info) => {
	await readerFixture(page, { search: true })
	const shot = (name: string) =>
		page.screenshot({
			path: info.outputPath(`search-${name}.png`),
			animations: 'disabled',
		})
	await page.goto('/search')
	await expect(page.getByText(m.search.intro)).toBeVisible()
	await shot('intro')
	await field(page).fill('tools')
	await expect(results(page)).toHaveCount(6)
	await shot('results')
	await result(page, 'tools').getByRole('link').click()
	await expect(article(page)).toBeVisible()
	await shot('post')
	await page.goto('/search?q=zzzz&kind=video')
	await expect(
		page.getByRole('heading', { name: m.search.nothing('zzzz') }),
	).toBeVisible()
	await shot('nothing')
	await page.goto('/')
	const list = page.getByRole('region', { name: m.posts })
	await list.getByRole('searchbox', { name: m.filterByTitle }).fill('tools')
	await expect(
		list.getByRole('link', { name: m.search.carryOver('tools') }),
	).toBeVisible()
	await shot('carry-over-empty')
	await list.getByRole('searchbox', { name: m.filterByTitle }).fill('craft')
	await expect(
		list.getByRole('link', { name: m.search.carryOver('craft') }),
	).toBeVisible()
	await shot('carry-over-row')
})

test('words typed beside an open Post survive closing it', async ({ page }) => {
	test.skip(!wide(page), 'On a phone the Post covers the field')
	await readerFixture(page, { search: true })
	await page.goto('/search?q=rhythm')
	await results(page).first().click()
	await expect(article(page)).toBeVisible()
	await field(page).fill('bridge')
	await expect(result(page, 'bridges')).toBeVisible()
	await expect(page).toHaveURL(/q=bridge&post=/)
	await article(page).focus()
	await page.keyboard.press('Escape')
	await expect(page).toHaveURL('/search?q=bridge')
	await expect(field(page)).toHaveValue('bridge')
	await expect(result(page, 'bridges')).toBeVisible()
})

test('Help explains search only where there is search', async ({ page }) => {
	const guide = m.help.guides['find-a-post']
	const main = page.getByRole('main')
	await readerFixture(page, { search: true })
	await page.goto('/help')
	await main.getByRole('link', { name: new RegExp(`^${guide.title}`) }).click()
	await expect(
		main.getByRole('heading', { name: guide.title, level: 1 }),
	).toBeVisible()
	await main.getByRole('link', { name: guide.action }).click()
	await expect(page).toHaveURL('/search')
	await expect(field(page)).toBeFocused()
})

test('without search, Help has no guide for it', async ({ page }) => {
	const guide = m.help.guides['find-a-post']
	await readerFixture(page)
	await page.goto('/help')
	await expect(
		page.getByRole('link', {
			name: new RegExp(`^${m.help.guides.topics.title}`),
		}),
	).toBeVisible()
	await expect(
		page.getByRole('link', { name: new RegExp(`^${guide.title}`) }),
	).toHaveCount(0)
	await page.goto('/help/find-a-post')
	await expect(
		page.getByRole('heading', { name: guide.title, level: 1 }),
	).toHaveCount(0)
})

const overlay = (page: Page) => page.locator('[data-search-overlay]')
const overlayField = (page: Page) =>
	overlay(page).getByRole('combobox', { name: m.search.title })
const wide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 768

test('the overlay works by keyboard alone', async ({ page }) => {
	test.skip(!wide(page), 'Phones go to the page')
	await readerFixture(page, { search: true })
	await page.goto('/')
	// The shortcut works while typing in a filter, which gets the focus back.
	const filter = page
		.getByRole('region', { name: m.posts })
		.getByRole('searchbox', { name: m.filterByTitle })
	await filter.focus()
	await page.keyboard.press('Control+k')
	await expect(overlayField(page)).toBeFocused()
	await expect(overlay(page).getByRole('option')).toHaveCount(0)
	await page.keyboard.press('Escape')
	await expect(overlay(page)).toHaveCount(0)
	await expect(filter).toBeFocused()

	await page.keyboard.press('Control+k')
	await page.keyboard.type('tools')
	const options = overlay(page).getByRole('option')
	await expect(options).toHaveCount(5)
	await expect(
		overlay(page).getByRole('link', { name: m.search.seeAll(6) }),
	).toBeVisible()
	const enterHint = overlay(page).locator('[data-key-hint]')
	await expect(enterHint).toHaveCount(1)
	await page.keyboard.press('ArrowDown')
	await expect(enterHint).toHaveCount(0)
	await page.keyboard.press('ArrowDown')
	await expect(overlayField(page)).toBeFocused()
	await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true')
	await expect(overlayField(page)).toHaveAttribute(
		'aria-activedescendant',
		(await options.nth(1).getAttribute('id'))!,
	)
	const chosen = await options.nth(1).getAttribute('data-post-id')
	await page.keyboard.press('Enter')
	await expect(page).toHaveURL(`/search?q=tools&post=${chosen}`)
	await expect(overlay(page)).toHaveCount(0)
	await expect(article(page)).toBeFocused()
	await expect(results(page)).toHaveCount(6)

	// On the page the same key goes to its field.
	await page.keyboard.press('Control+k')
	await expect(field(page)).toBeFocused()
	await expect(overlay(page)).toHaveCount(0)
})

test('Enter without a chosen result opens the page in its field', async ({
	page,
}) => {
	test.skip(!wide(page), 'Phones go to the page')
	await readerFixture(page, { search: true })
	await page.goto('/notifications')
	await rail(page).getByRole('link', { name: m.search.nav }).click()
	await expect(overlayField(page)).toBeFocused()
	await page.keyboard.type('bridge')
	await page.keyboard.press('Enter')
	await expect(page).toHaveURL('/search?q=bridge')
	await expect(field(page)).toBeFocused()
	await expect(field(page)).toHaveValue('bridge')
	await expect(result(page, 'bridges')).toBeVisible()

	// Back leads to where the overlay opened, with the words still in it.
	await page.goBack()
	await expect(page).toHaveURL('/notifications')
	await page.keyboard.press('Control+k')
	await expect(overlayField(page)).toHaveValue('bridge')
	await page.keyboard.type('craft')
	await expect(overlayField(page)).toHaveValue('craft')
	await expect(overlay(page).getByRole('option')).toHaveCount(1)
	await overlay(page).locator('[data-post-id="craft"]').click()
	await expect(page).toHaveURL(/\/search\?q=craft&post=craft/)
})

test('the overlay says when nothing matches or search is down', async ({
	page,
}) => {
	test.skip(!wide(page), 'Phones go to the page')
	await readerFixture(page, { search: true })
	await page.goto('/')
	await expect(rail(page)).toBeVisible()
	await page.keyboard.press('Control+k')
	await page.keyboard.type('zzzz')
	await expect(overlay(page).getByText(m.search.nothing('zzzz'))).toBeVisible()
	const recover = await failSearch(page, {
		status: 503,
		json: { error: 'search-unavailable' },
	})
	await overlayField(page).fill('craft')
	await expect(overlay(page).getByText(m.search.downTitle)).toBeVisible()
	recover()
	await overlay(page).getByRole('button', { name: m.retry }).click()
	await expect(overlay(page).getByRole('option').first()).toBeVisible()
})

test('a reader’s own Ctrl+K keeps its action', async ({ page }) => {
	await readerFixture(page, {
		search: true,
		shortcuts: { 'go.digests': 'ctrl+k' },
	})
	await page.goto('/')
	await expect(rail(page)).toBeVisible()
	await page.keyboard.press('Control+k')
	await expect(page).toHaveURL('/digests')
	await expect(overlay(page)).toHaveCount(0)
})

test('the slash key still goes to the list’s filter', async ({ page }) => {
	await readerFixture(page, { search: true })
	await page.goto('/')
	await expect(
		page.getByRole('region', { name: m.posts }).getByRole('searchbox'),
	).toBeVisible()
	await page.keyboard.press('/')
	await expect(
		page
			.getByRole('region', { name: m.posts })
			.getByRole('searchbox', { name: m.filterByTitle }),
	).toBeFocused()
	await expect(overlay(page)).toHaveCount(0)
})

test('on a Mac the shortcut is Command+K', async ({ page }) => {
	test.skip(!wide(page), 'Phones go to the page')
	await page.addInitScript(() => {
		Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' })
		Object.defineProperty(navigator, 'userAgentData', { get: () => undefined })
	})
	await readerFixture(page, { search: true })
	await page.goto('/')
	await expect(rail(page)).toBeVisible()
	await page.keyboard.press('Control+k')
	await expect(overlay(page)).toHaveCount(0)
	await page.keyboard.press('Meta+k')
	await expect(overlayField(page)).toBeFocused()
})

test('Search on a phone goes to the page, also from a Post opened there', async ({
	page,
}) => {
	test.skip(wide(page), 'Phones only')
	await readerFixture(page, { search: true })
	await page.goto('/')
	const link = rail(page).getByRole('link', { name: m.search.nav })
	await link.click()
	await expect(page).toHaveURL('/search')
	await expect(field(page)).toBeFocused()
	await page.goto('/search?q=rhythm&post=craft')
	await expect(article(page)).toBeVisible()
	await link.click()
	await expect(article(page)).toHaveCount(0)
	await expect(field(page)).toBeFocused()
	await expect(field(page)).toHaveValue('rhythm')
})

for (const reducedMotion of ['reduce', 'no-preference'] as const)
	test(`the overlay becomes the page with motion: ${reducedMotion}`, async ({
		page,
	}) => {
		test.skip(!wide(page), 'Phones go to the page')
		await page.emulateMedia({ reducedMotion })
		await page.addInitScript(() => {
			const counted = window as unknown as { transitions: number }
			counted.transitions = 0
			const start = document.startViewTransition.bind(document)
			document.startViewTransition = (change) => {
				counted.transitions += 1
				return start(change)
			}
		})
		await readerFixture(page, { search: true })
		await page.goto('/')
		await expect(rail(page)).toBeVisible()
		await page.keyboard.press('Control+k')
		await page.keyboard.type('bridge')
		await expect(overlay(page).getByRole('option')).toHaveCount(1)
		await page.keyboard.press('Enter')
		await expect(field(page)).toBeFocused()
		await expect(overlay(page)).toHaveCount(0)
		expect(
			await page.evaluate(
				() => (window as unknown as { transitions: number }).transitions,
			),
		).toBe(reducedMotion === 'reduce' ? 0 : 1)
	})

test('review the search overlay @visual', async ({ page }, info) => {
	test.skip(!wide(page), 'Phones go to the page')
	await readerFixture(page, { search: true })
	await page.goto('/')
	await expect(rail(page)).toBeVisible()
	await page.keyboard.press('Control+k')
	const shot = (name: string) =>
		page.screenshot({
			path: info.outputPath(`overlay-${name}.png`),
			animations: 'disabled',
		})
	await expect(overlayField(page)).toBeFocused()
	await shot('empty')
	await page.keyboard.type('tools')
	await expect(overlay(page).getByRole('option')).toHaveCount(5)
	await page.keyboard.press('ArrowDown')
	await shot('results')
	await overlayField(page).fill('zzzz')
	await expect(overlay(page).getByText(m.search.nothing('zzzz'))).toBeVisible()
	await shot('nothing')
})

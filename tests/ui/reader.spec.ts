import { test, expect, type Page, rawServerText } from './test'
import { watchDialogClosing } from './closing'
import { readerFixture, source } from './fixtures'
import { ANY, inOrder, m, startsWith, whole } from '../copy'

const sourceUrl = `/?source=${encodeURIComponent(source)}`

async function openAddSubscription(page: Page) {
	const navigation = page.getByRole('navigation', { name: m.mainNavigation })
	await expect(navigation).toBeVisible()
	const more = navigation.getByRole('button', { name: m.more, exact: true })
	if (await more.isVisible()) {
		await more.click()
		await page
			.getByRole('menuitem', { name: m.addASubscription, exact: true })
			.click()
	} else
		await navigation.getByRole('button', { name: m.addASubscription }).click()
}

test.beforeEach(async ({ page }) => {
	await readerFixture(page)
})

test('navigation order and keyboard post actions preserve independent marks', async ({
	page,
	isMobile,
}) => {
	await page.goto(sourceUrl)
	const navigation = page.getByRole('navigation', { name: m.mainNavigation })
	// Accessible names, in order: the badge's number is visual only, so the
	// Subscriptions name carries the unread count once.
	const links = navigation.getByRole('link')
	await expect(links).toHaveCount(3)
	await expect(links.nth(0)).toHaveAccessibleName(
		m.unreadCount(m.subscriptions, 4),
	)
	await expect(links.nth(1)).toHaveAccessibleName(m.favorites)
	await expect(links.nth(2)).toHaveAccessibleName(m.later)
	await expect(links.nth(0).locator('[data-count-badge]')).toHaveAttribute(
		'aria-hidden',
		'true',
	)
	const region = page.getByRole('region', { name: m.posts })
	const first = region.getByRole('button', {
		name: m.postOptions('The quiet craft of maintaining software'),
	})
	await first.focus()
	await page.keyboard.press('Enter')
	await expect(
		page.getByRole('menuitemcheckbox', { name: m.removeFromLater }),
	).toBeChecked()
	await page.getByRole('menuitemcheckbox', { name: m.removeFromLater }).click()
	await first.click()
	await expect(
		page.getByRole('menuitemcheckbox', { name: m.saveForLater }),
	).not.toBeChecked()
	await expect(
		page.getByRole('menuitemcheckbox', { name: m.removeFromFavorites }),
	).toBeChecked()
	await page.getByRole('menuitem', { name: m.markRead, exact: true }).click()
	await region
		.getByRole('link', {
			name: m.openPost('The quiet craft of maintaining software'),
		})
		.click()
	if (isMobile) {
		const actions = page
			.locator('article')
			.getByRole('button', { name: startsWith(m.postOptions(ANY)) })
		await actions.click()
		await expect(
			page.getByRole('menuitemcheckbox', { name: m.removeFromFavorites }),
		).toBeChecked()
		await page.getByRole('menuitemcheckbox', { name: m.saveForLater }).click()
		await actions.click()
		await expect(
			page.getByRole('menuitemcheckbox', { name: m.removeFromLater }),
		).toBeChecked()
		await expect(
			page.getByRole('menuitem', { name: m.markUnread, exact: true }),
		).toBeVisible()
		await expect(
			page.getByRole('menuitem', { name: m.openOriginal }),
		).toHaveAttribute('href', 'https://example.com/article')
	} else {
		await expect(
			page.getByRole('button', { name: m.favorited, exact: true }),
		).toHaveAttribute('aria-pressed', 'true')
		const later = page.getByRole('button', { name: m.later, exact: true })
		await later.click()
		const saved = page.getByRole('button', {
			name: m.savedForLater,
			exact: true,
		})
		await expect(saved).toHaveAttribute('aria-pressed', 'true')
		await expect(
			page.getByRole('button', { name: m.markUnread, exact: true }),
		).toBeVisible()
	}
})

test('collection filters, sorting and empty results stay inside the Posts region', async ({
	page,
}) => {
	await page.goto('/?source=later')
	const region = page.getByRole('region', { name: m.posts })
	// Collections page by publication time by default (#37 §3).
	await expect(
		region.getByRole('link', { name: startsWith(m.openPost(ANY)) }).first(),
	).toHaveAttribute(
		'aria-label',
		m.openPost('The quiet craft of maintaining software'),
	)
	await region.getByRole('button', { name: m.sortPosts }).click()
	await page
		.getByRole('menuitemradio', { name: m.oldestAdded, exact: true })
		.click()
	await expect(
		region.getByRole('link', { name: startsWith(m.openPost(ANY)) }).first(),
	).toHaveAttribute('aria-label', m.openPost('A conversation about making'))
	await region.getByRole('button', { name: m.sortPosts }).click()
	await page
		.getByRole('menuitemradio', { name: m.newestAdded, exact: true })
		.click()
	await expect(
		region.getByRole('link', { name: startsWith(m.openPost(ANY)) }).first(),
	).toHaveAttribute(
		'aria-label',
		m.openPost('The patient work of building a city'),
	)
	await region.getByRole('button', { name: m.filterPosts }).click()
	await page
		.getByRole('combobox', { name: m.kind, exact: true })
		.selectOption('video')
	await page.getByRole('button', { name: m.closeFilters }).click()
	await expect(
		region.getByRole('link', { name: startsWith(m.openPost(ANY)) }),
	).toHaveCount(1)
	await region
		.getByRole('searchbox', { name: m.filterByTitle })
		.fill('No matching title')
	await expect(
		region.getByText(m.clearYourFilters, { exact: false }),
	).toBeVisible()
	await expect(
		region.getByRole('link', { name: startsWith(m.openPost(ANY)) }),
	).toHaveCount(0)
})

test('the Unread filter an unread link turns on stays visible and can be turned off', async ({
	page,
}) => {
	// A new-Posts Notification opens the Source with `unread=1`; the filter is
	// kept for that view, so reopening it without the link still filters.
	await page.goto(`${sourceUrl}&unread=1`)
	const region = page.getByRole('region', { name: m.posts })
	const posts = region.getByRole('link', { name: startsWith(m.openPost(ANY)) })
	const filterButton = region.getByRole('button', { name: m.filterPosts })
	const unread = page.getByRole('switch', { name: m.unreadOnly })
	await expect(posts).toHaveCount(2)
	await page.goto(sourceUrl)
	await expect(posts).toHaveCount(2)
	await expect(filterButton).toHaveText(whole(m.filters, '1'))
	await filterButton.click()
	await expect(unread).toBeChecked()
	await unread.click()
	await expect(posts).toHaveCount(3)
	await unread.click()
	await expect(posts).toHaveCount(2)
	await page.getByRole('button', { name: m.clearFilters }).click()
	await expect(posts).toHaveCount(3)
	await expect(unread).not.toBeChecked()
})

test('lists that ignore the Unread filter offer no control for it', async ({
	page,
}) => {
	// New posts holds unread Posts only; Favorites and Later show read ones too.
	for (const path of ['/', '/?source=favorite', '/?source=later']) {
		await page.goto(path)
		const region = page.getByRole('region', { name: m.posts })
		await region.getByRole('button', { name: m.filterPosts }).click()
		await expect(
			page.getByRole('button', { name: m.closeFilters }),
		).toBeVisible()
		await expect(page.getByRole('switch', { name: m.unreadOnly })).toHaveCount(
			0,
		)
	}
})

test('subscription unread filter composes with search', async ({ page }) => {
	await page.goto('/?source=subscriptions')
	const subscriptions = page.getByRole('complementary', {
		name: m.subscriptions,
		exact: true,
	})
	await subscriptions.getByRole('button', { name: m.filterSources }).click()
	await page.getByRole('switch', { name: m.unreadOnly }).click()
	await page.getByRole('button', { name: m.closeFilters }).click()
	await expect(
		subscriptions.getByRole('link', {
			name: startsWith(m.openSubscription(ANY, ANY)),
		}),
	).toHaveCount(3)
	await subscriptions
		.getByRole('searchbox', { name: m.filterSubscriptions })
		.fill('Increment')
	await expect(
		subscriptions.getByRole('link', {
			name: startsWith(m.openSubscription(ANY, ANY)),
		}),
	).toHaveCount(1)
})

test('review screenshots', { tag: '@visual' }, async ({ page }, info) => {
	for (const [name, url] of [
		['subscriptions', '/'],
		['source', sourceUrl],
		['favorites', '/?source=favorite'],
		['later', '/?source=later'],
		['post', `${sourceUrl}&post=craft`],
	]) {
		await page.goto(url)
		await expect(
			page.getByRole('navigation', { name: m.mainNavigation }),
		).toBeVisible()
		if (name !== 'subscriptions')
			await expect(
				page
					.getByRole('region', { name: m.posts })
					.getByRole('heading', { level: 1 }),
			).toBeVisible()
		await page.evaluate(() => document.fonts.ready)
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true)
		await page.screenshot({
			path: info.outputPath(`${name}.png`),
			animations: 'disabled',
		})
	}
})

test('Post links describe personal context and mobile dates remain intact', async ({
	page,
}) => {
	await page.goto('/?source=later')
	const posts = page.getByRole('region', { name: m.posts })
	const craft = posts.getByRole('link', {
		name: m.openPost('The quiet craft of maintaining software'),
	})
	await expect(craft).toHaveAccessibleDescription(
		inOrder('Increment', '19 Nov', m.unread, m.inFavorites, m.savedForLater),
	)
	const dates = posts.locator('time')
	for (const date of await dates.all()) {
		expect(
			await date.evaluate((element) => getComputedStyle(element).whiteSpace),
		).toBe('nowrap')
	}
})

test(
	'Try again recovers Posts after a temporary load error',
	{ tag: '@visual' },
	async ({ page }, info) => {
		const options = { failItems: true }
		await readerFixture(page, options)
		await page.goto(sourceUrl)
		const posts = page.getByRole('region', { name: m.posts })
		await expect(posts.getByRole('status')).toHaveText(m.errors.unavailable)
		await expect(posts).not.toContainText('Raw server text')
		await page.screenshot({ path: info.outputPath('posts-error.png') })
		options.failItems = false
		await posts.getByRole('button', { name: m.retry, exact: true }).click()
		await expect(
			posts.getByRole('link', { name: startsWith(m.openPost(ANY)) }),
		).toHaveCount(3)
	},
)

test('article sanitization retains safe image geometry and removes unsafe markup', async ({
	page,
}) => {
	// Exercises the real render path: API content -> articleHtml -> rendered article.
	await readerFixture(page, {
		articleContent:
			'<p><a href="https://example.com/article">Article link</a></p><img src="https://example.com/a.png" width="640" height="480" onerror="window.__xss = true"><img src="http://example.com/unsafe.png"><img src="https://example.com/b.png" width="bad" height="-1"><script>window.__xss = true</script>',
	})
	await page.goto(`${sourceUrl}&post=craft`)
	const prose = page.locator('.prose')
	await expect(prose).toBeVisible()
	await expect(prose.getByRole('link', { name: 'Article link' })).toHaveCSS(
		'text-decoration-line',
		'underline',
	)
	const result = await prose.evaluate((root) => ({
		images: [...root.querySelectorAll('img')].map((img) => ({
			loading: img.loading,
			decoding: img.decoding,
			width: img.getAttribute('width'),
			height: img.getAttribute('height'),
			handler: img.hasAttribute('onerror'),
		})),
		scripts: root.querySelectorAll('script').length,
		xss: (window as unknown as { __xss?: boolean }).__xss ?? false,
	}))
	expect(result).toEqual({
		images: [
			{
				loading: 'lazy',
				decoding: 'async',
				width: '640',
				height: '480',
				handler: false,
			},
			{
				loading: 'lazy',
				decoding: 'async',
				width: null,
				height: null,
				handler: false,
			},
		],
		scripts: 0,
		xss: false,
	})
})

test('sign-in email correction returns to email entry with no stale code', async ({
	page,
}, info) => {
	await page.route('**/api/auth/me', (route) =>
		route.fulfill({ status: 401, json: { error: 'signed-out' } }),
	)
	await page.route('**/api/auth/sign-in/request', (route) =>
		route.fulfill({ json: { ok: true } }),
	)
	await page.goto('/sign-in')
	await page
		.getByRole('textbox', { name: m.emailAddress })
		.fill('typo@example.com')
	await page.getByRole('button', { name: m.sendSignInCode }).click()
	await page.getByRole('textbox', { name: m.sixDigitCode }).fill('123456')
	await page.screenshot({ path: info.outputPath('sign-in-code.png') })
	await page.getByRole('button', { name: m.changeEmail, exact: true }).click()
	await expect(page.getByRole('textbox', { name: m.emailAddress })).toHaveValue(
		'typo@example.com',
	)
	await page
		.getByRole('textbox', { name: m.emailAddress })
		.fill('correct@example.com')
	await page.getByRole('button', { name: m.sendSignInCode }).click()
	await expect(page.getByRole('textbox', { name: m.sixDigitCode })).toHaveValue(
		'',
	)
})

test('signing in goes straight from the code form to the reader, with no account screen between', async ({
	page,
}, info) => {
	let signedIn = false
	await page.route('**/api/auth/me', (route) =>
		signedIn
			? route.fallback()
			: route.fulfill({ status: 401, json: { error: 'signed-out' } }),
	)
	await page.route('**/api/auth/sign-in/verify', (route) => {
		signedIn = true
		return route.fulfill({
			json: {
				id: 'visual-review',
				email: 'reader@local.test',
				searchEnabled: false,
				searchText: true,
			},
		})
	})
	// A slow Subscriptions load widens the window in which an intermediate
	// screen could render.
	await page.route('**/api/feed?*', async (route) => {
		await new Promise((resolve) => setTimeout(resolve, 600))
		await route.fallback()
	})
	await page.goto('/sign-in')
	// Records every distinct heading and whether the signed-in account summary
	// ever rendered, across the client-side navigation to the reader.
	await page.evaluate((signedInAs) => {
		const seen = new Set<string>()
		const record = () => {
			for (const heading of document.querySelectorAll('h1'))
				seen.add(heading.textContent?.trim() ?? '')
			if (document.body.textContent?.includes(signedInAs))
				seen.add('account summary')
		}
		record()
		new MutationObserver(record).observe(document.body, {
			subtree: true,
			childList: true,
			characterData: true,
		})
		Object.assign(window, { seenScreens: seen })
	}, m.signedInAs)
	await page
		.getByRole('textbox', { name: m.emailAddress })
		.fill('reader@local.test')
	await page.getByRole('button', { name: m.sendSignInCode }).click()
	await page.getByRole('textbox', { name: m.sixDigitCode }).fill('123456')
	await page.getByRole('button', { name: m.signIn, exact: true }).click()
	// The form stays busy while the reader loads.
	await expect(
		page.getByRole('button', { name: m.signingIn, exact: true }),
	).toBeDisabled()
	// The wait shows the busy indicator inside the button.
	await expect(
		page
			.getByRole('button', { name: m.signingIn, exact: true })
			.locator('[data-spinner]'),
	).toBeVisible()
	await page.screenshot({ path: info.outputPath('signing-in.png') })
	await expect(page).toHaveURL(/\/$/)
	await expect(
		page.getByRole('navigation', { name: m.mainNavigation }),
	).toBeVisible()
	const seen = await page.evaluate(() => [
		...(window as unknown as { seenScreens: Set<string> }).seenScreens,
	])
	expect(seen).not.toContain('account summary')
})

test(
	'review polished dialogs and keyboard navigation labels',
	{ tag: '@visual' },
	async ({ page }, info) => {
		await page.goto(sourceUrl)
		const navigation = page.getByRole('navigation', { name: m.mainNavigation })
		const later = navigation.getByRole('link', { name: m.later, exact: true })
		await later.focus()
		await expect(page.locator('[data-tooltip-content]')).toContainText(m.later)
		await page.screenshot({ path: info.outputPath('navigation-tooltip.png') })
		await page.keyboard.press('Escape')
		await openAddSubscription(page)
		const dialog = page.getByRole('dialog')
		await expect(dialog).toBeVisible()
		await page.screenshot({ path: info.outputPath('add-subscription.png') })
		await dialog.getByRole('button', { name: m.close, exact: true }).click()
		await page
			.getByRole('region', { name: m.posts })
			.getByRole('button', { name: m.unsubscribeSource('Increment') })
			.click()
		const unsubscribeItem = page.getByRole('menuitem', {
			name: m.unsubscribe,
			exact: true,
		})
		await expect(unsubscribeItem).toHaveClass(/\btext-danger\b/)
		await unsubscribeItem.click()
		await expect(
			page.getByRole('button', { name: m.keepSubscription }),
		).toBeVisible()
		await expect(
			page.getByRole('dialog').getByRole('button', { name: m.unsubscribe }),
		).toHaveClass(/\bbg-danger\b/)
		await page.screenshot({
			path: info.outputPath('unsubscribe.png'),
			animations: 'disabled',
		})
		await page.getByRole('button', { name: m.keepSubscription }).click()
		await expect(page.getByRole('dialog')).toHaveCount(0)
	},
)

test(
	'review public and sign-in states',
	{ tag: '@visual' },
	async ({ page }, info) => {
		await readerFixture(page, { signedOut: true })
		await page.goto('/')
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
		await page.evaluate(() => document.fonts.ready)
		await page.screenshot({
			path: info.outputPath('public.png'),
			animations: 'disabled',
			fullPage: true,
		})
		await page.goto('/sign-in')
		await expect(
			page.getByRole('textbox', { name: m.emailAddress }),
		).toBeVisible()
		await page.evaluate(() => document.fonts.ready)
		await page.screenshot({
			path: info.outputPath('sign-in-email.png'),
			animations: 'disabled',
		})
		await page
			.getByRole('textbox', { name: m.emailAddress })
			.fill('reader@local.test')
		await page.getByRole('button', { name: m.sendSignInCode }).click()
		await expect(
			page.getByRole('textbox', { name: m.sixDigitCode }),
		).toBeVisible()
		await page.screenshot({
			path: info.outputPath('sign-in-code.png'),
			animations: 'disabled',
		})
	},
)

test('sign-in recovery stays available through resend, busy and invalid-code states', async ({
	page,
}, info) => {
	await readerFixture(page, { signedOut: true })
	let requests = 0
	let releaseResend!: () => void
	const resend = new Promise<void>((resolve) => {
		releaseResend = resolve
	})
	await page.route('**/api/auth/sign-in/request', async (route) => {
		requests += 1
		if (requests === 2) await resend
		await route.fulfill({ json: { ok: true } })
	})
	await page.route('**/api/auth/sign-in/verify', (route) =>
		route.fulfill(
			rawServerText({
				status: 401,
				json: { error: 'invalid-code', message: 'That code didn’t work.' },
			}),
		),
	)
	await page.goto('/sign-in')
	await page
		.getByRole('textbox', { name: m.emailAddress })
		.fill('reader@local.test')
	await page.getByRole('textbox', { name: m.emailAddress }).press('Enter')
	await expect(
		page.getByRole('heading', { name: m.checkYourEmail }),
	).toBeVisible()
	const code = page.getByRole('textbox', { name: m.sixDigitCode })
	const changeEmail = page.getByRole('button', { name: m.changeEmail })
	const resendCode = page.getByRole('button', { name: m.resendCode })
	await changeEmail.focus()
	await page.keyboard.press('Tab')
	await expect(resendCode).toBeFocused()
	await page.keyboard.press('Enter')
	await expect(code).toBeDisabled()
	await expect(changeEmail).toBeDisabled()
	await expect(resendCode).toBeDisabled()
	await page.screenshot({ path: info.outputPath('sign-in-busy.png') })
	releaseResend()
	await expect(page.getByRole('status')).toHaveText(m.aNewCodeIsOnItsWay)
	expect(requests).toBe(2)
	await code.fill('123456')
	await code.press('Enter')
	// The failure sits under the field it is about, which is marked invalid.
	await expect(page.getByRole('alert')).toHaveText(m.errors.invalidCode)
	await expect(code).toHaveAttribute('aria-invalid', 'true')
	await expect(code).toHaveAccessibleDescription(m.errors.invalidCode)
	await expect(page.getByRole('status')).toHaveCount(0)
	await expect(code).toBeEnabled()
	await expect(changeEmail).toBeEnabled()
	await expect(resendCode).toBeEnabled()
	await page.screenshot({ path: info.outputPath('sign-in-error.png') })
	await changeEmail.click()
	await expect(page.getByRole('textbox', { name: m.emailAddress })).toHaveValue(
		'reader@local.test',
	)
	await expect(page.getByRole('status')).toHaveCount(0)
	await expect(page.getByRole('alert')).toHaveCount(0)
})

test('one explicit sort menu, Kind icons and compact post header', async ({
	page,
}) => {
	await page.goto('/?source=subscriptions')
	const subscriptions = page.getByRole('complementary', {
		name: m.subscriptions,
		exact: true,
	})
	await expect(
		subscriptions
			.getByRole('tab', { name: startsWith(`${m.posts}:`) })
			.locator('svg'),
	).toHaveCount(1)
	await subscriptions
		.getByRole('button', { name: m.sortSources, exact: true })
		.click()
	await page
		.getByRole('menuitemradio', { name: m.titleAZ, exact: true })
		.click()
	const links = subscriptions.getByRole('link', {
		name: startsWith(m.openSubscription(ANY, ANY)),
	})
	const firstHref = await links.first().getAttribute('href')
	await expect(
		subscriptions.getByRole('button', { name: 'Reverse sort order' }),
	).toHaveCount(0)
	await subscriptions.getByRole('button', { name: m.sortSources }).click()
	await page
		.getByRole('menuitemradio', { name: m.titleZA, exact: true })
		.click()
	await expect(links.last()).toHaveAttribute('href', firstHref!)
	await page.goto(sourceUrl)
	const posts = page.getByRole('region', { name: m.posts })
	await posts
		.getByRole('link', { name: startsWith(m.openPost(ANY)) })
		.first()
		.click()
	await expect(page).toHaveURL(/\?source=r_[a-z0-9]+&post=craft$/)
	const article = page.locator('article')
	const title = await article.getByRole('heading', { level: 1 }).boundingBox()
	const back = await article
		.getByRole('link', { name: m.backToPosts })
		.boundingBox()
	expect(Math.abs(title!.y - back!.y)).toBeLessThan(12)
	expect(
		await article
			.locator('.prose')
			.evaluate((el) => el.getBoundingClientRect().top),
	).toBeLessThan(400)
	await page.reload()
	await expect(article.getByRole('heading', { level: 1 })).toBeVisible()
	if (page.viewportSize()!.width >= 768) {
		await page.setViewportSize({ width: 900, height: 960 })
		await expect(
			article.getByRole('button', { name: startsWith(m.postOptions(ANY)) }),
		).toBeVisible()
		expect(
			(await article.locator('header').boundingBox())!.height,
		).toBeLessThan(180)
	}
})

test('subscription wizard previews before saving and supports editing and retries', async ({
	page,
}, info) => {
	let previewCalls = 0
	let saves = 0
	await page.route('**/api/feed/preview', async (route) => {
		previewCalls++
		if (previewCalls === 1)
			return route.fulfill(
				rawServerText({
					status: 422,
					json: {
						error: 'source-unavailable',
						message: 'Provider unavailable (503)',
					},
				}),
			)
		return route.fulfill({
			json: {
				ok: true,
				rssLink: source,
				feedTitle: 'Increment',
				kind: 'posts',
				posts: [
					{
						postId: 'preview',
						title: 'A preview of the Source',
						link: 'https://example.com',
						pubDate: '2026-11-19',
						contentSnippet: 'Preview',
					},
				],
			},
		})
	})
	await page.route('**/api/feed', async (route) => {
		saves++
		if (saves === 1)
			return route.fulfill(
				rawServerText({
					status: 503,
					json: { error: 'unavailable', message: 'Could not subscribe.' },
				}),
			)
		return route.fulfill({ json: { ok: true, rssLink: source } })
	})
	await page.goto('/')
	await openAddSubscription(page)
	const dialog = page.getByRole('dialog')
	await expect(
		dialog.getByRole('button', { name: m.subscribe, exact: true }),
	).toHaveCount(0)
	await expect(
		dialog.getByRole('textbox', { name: m.linkToSubscribe }),
	).toBeFocused()
	await dialog.getByRole('textbox', { name: m.linkToSubscribe }).fill(source)
	await dialog.getByRole('button', { name: m.continue, exact: true }).click()
	await expect(dialog.getByRole('alert')).toHaveText(m.errors.sourceUnavailable)
	await dialog.getByRole('button', { name: m.continue, exact: true }).click()
	await expect(
		dialog.getByRole('heading', { name: inOrder(m.posts, 'Increment') }),
	).toBeFocused()
	expect(saves).toBe(0)
	await page.screenshot({ path: info.outputPath('subscribe-review.png') })
	// The link stays editable; a change drops the Source that was found.
	await dialog.getByRole('textbox', { name: m.linkToSubscribe }).fill('')
	await expect(
		dialog.getByRole('button', { name: m.subscribe, exact: true }),
	).toHaveCount(0)
	await dialog.getByRole('textbox', { name: m.linkToSubscribe }).fill(source)
	await dialog.getByRole('button', { name: m.continue, exact: true }).click()
	await dialog.getByRole('button', { name: m.subscribe, exact: true }).click()
	await expect(dialog.getByRole('alert')).toHaveText(m.errors.unavailable)
	await dialog.getByRole('button', { name: m.subscribe, exact: true }).click()
	await expect(dialog).toHaveCount(0)
	await expect(
		page
			.getByRole('region', { name: m.posts })
			.getByRole('heading', { name: /Increment/ }),
	).toBeVisible()
	expect(previewCalls).toBe(3)
	expect(saves).toBe(2)
})

test(
	'review illustrated empty reader states',
	{ tag: '@visual' },
	async ({ page }, info) => {
		const options = {
			emptyPosts: true,
			emptyFeeds: false,
			noContent: false,
			returning: true,
		}
		await readerFixture(page, options)
		for (const [name, url, title] of [
			['favorites', '/?source=favorite', m.noFavoritesYet],
			['later', '/?source=later', m.nothingSavedForLater],
			['source', sourceUrl, m.noPostsYet],
		]) {
			await page.goto(url)
			const heading = page
				.getByRole('region', { name: m.posts })
				.getByRole('heading', { name: title, exact: true })
			await expect(heading).toBeVisible()
			await page.screenshot({ path: info.outputPath(`empty-${name}.png`) })
		}
		options.emptyFeeds = true
		await page.goto('/')
		const subscriptions = page.getByRole('complementary', {
			name: m.subscriptions,
			exact: true,
		})
		await expect(
			subscriptions.getByRole('heading', { name: m.noSubscriptionsYet }),
		).toBeVisible()
		await expect(
			page.getByRole('heading', { name: m.noSubscriptionsYet, exact: true }),
		).toHaveCount(1)
		// The column beside the Posts pane offers Add; the pane does not repeat it.
		await expect(
			page
				.getByRole('region', { name: m.posts })
				.getByRole('button', { name: m.addASubscription }),
		).toHaveCount(0)
		await page.screenshot({ path: info.outputPath('empty-subscriptions.png') })
		options.emptyFeeds = false
		options.emptyPosts = false
		options.noContent = true
		await page.goto(`${sourceUrl}&post=craft`)
		await expect(
			page.getByRole('heading', { name: m.noWrittenContent, exact: true }),
		).toBeVisible()
		await page.screenshot({ path: info.outputPath('empty-content.png') })
		await page.goto(`${sourceUrl}&post=missing`)
		await expect(
			page.getByRole('heading', { name: m.postUnavailable, exact: true }),
		).toBeVisible()
		await page.screenshot({ path: info.outputPath('empty-unavailable.png') })
		await page.getByRole('link', { name: m.backToPosts, exact: true }).click()
		await expect(
			page
				.getByRole('region', { name: m.posts })
				.getByRole('heading', { name: /Increment/ }),
		).toBeVisible()
	},
)

test('compact source and URL Post references survive reload while old deep links still open', async ({
	page,
}) => {
	await readerFixture(page, { urlPostIds: true })
	await page.goto(sourceUrl)
	const title = 'The quiet craft of maintaining software'
	await page.getByRole('link', { name: m.openPost(title) }).click()
	await expect(page).toHaveURL(/\?source=r_[a-z0-9]+&post=r_[a-z0-9]+$/)
	await page.reload()
	await expect(
		page.locator('article').getByRole('heading', { name: title }),
	).toBeVisible()
	await page.goto(
		`${sourceUrl}&post=${encodeURIComponent('https://example.com/the-quiet-craft/')}`,
	)
	await expect(
		page.locator('article').getByRole('heading', { name: title }),
	).toBeVisible()
})

test(
	'review app navigation keeps account actions in More on mobile',
	{ tag: '@visual' },
	async ({ page, isMobile }, info) => {
		const options = { signedOut: false }
		await readerFixture(page, options)
		await page.route('**/api/auth/sign-out', (route) => {
			options.signedOut = true
			return route.fulfill({ json: { ok: true } })
		})
		await page.goto('/?source=favorite')
		const nav = page.getByRole('navigation', { name: m.mainNavigation })
		await expect(nav).toBeVisible()

		await expect(nav.getByRole('link')).toHaveCount(3)
		await expect(
			nav.getByRole('button', { name: /Use (light|dark) theme/ }),
		).toHaveCount(0)
		await expect(nav.getByRole('button', { name: m.signOut })).toHaveCount(0)
		await nav
			.getByRole('button', {
				name: isMobile ? m.more : m.accountMenu,
				exact: true,
			})
			.click()
		if (isMobile)
			await expect(
				page.getByRole('menuitem', { name: m.addASubscription }),
			).toBeVisible()
		await expect(
			page.getByRole('menuitem', { name: m.settings, exact: true }),
		).toBeVisible()
		await expect(
			page.getByRole('menuitem', { name: /Use (light|dark) theme/ }),
		).toHaveCount(0)
		await page.screenshot({ path: info.outputPath('account-menu.png') })
		await page.getByRole('menuitem', { name: m.signOut, exact: true }).click()

		await expect(
			page.getByRole('link', { name: m.signIn, exact: true }),
		).toBeVisible()
	},
)

test('filtered subscriptions retain their controls instead of entering the new-account layout', async ({
	page,
}) => {
	await page.goto('/?source=subscriptions')
	const subscriptions = page.getByRole('complementary', {
		name: m.subscriptions,
		exact: true,
	})
	await subscriptions
		.getByRole('searchbox', { name: m.filterSubscriptions })
		.fill('No matching source')
	await expect(
		subscriptions.getByRole('heading', { name: m.noMatchingSubscriptions }),
	).toBeVisible()
	await expect(
		subscriptions.getByRole('button', { name: m.sortSources }),
	).toBeVisible()
	await expect(
		subscriptions.getByRole('tab', { name: startsWith(`${m.all}:`) }),
	).toBeVisible()
	await subscriptions
		.getByRole('searchbox', { name: m.filterSubscriptions })
		.fill('')
	await expect(
		subscriptions.getByRole('link', {
			name: startsWith(m.openSubscription(ANY, ANY)),
		}),
	).toHaveCount(4)
})

test('settings exposes General and Appearance and remembers the chosen theme', async ({
	page,
	isMobile,
}, testInfo) => {
	await page.goto(sourceUrl)
	await page
		.getByRole('button', {
			name: isMobile ? m.more : m.accountMenu,
			exact: true,
		})
		.click()
	await page
		.getByRole('menuitem', {
			name: m.settings,
			exact: true,
		})
		.click()
	await expect(
		page.getByRole('tab', { name: m.general, exact: true }),
	).toHaveAttribute('aria-selected', 'true')
	await expect(page.getByLabel(m.language, { exact: true })).toHaveValue('en')
	await expect(
		page.getByLabel(m.language, { exact: true }).locator('option'),
	).toHaveText(['English'])
	await page.screenshot({ path: testInfo.outputPath('settings-general.png') })
	await page.getByRole('tab', { name: m.appearance, exact: true }).click()
	await expect(
		page.getByRole('tab', { name: m.appearance, exact: true }),
	).toHaveAttribute('data-state', 'active')
	await expect(
		page.getByRole('tab', { name: m.general, exact: true }),
	).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
	await page.screenshot({
		path: testInfo.outputPath('settings-appearance.png'),
	})
	const chosen = testInfo.project.name.endsWith('dark') ? 'light' : 'dark'
	await page.getByLabel(m.colorTheme, { exact: true }).selectOption(chosen)
	await expect(page.locator('html')).toHaveClass(
		chosen === 'dark' ? 'dark' : '',
	)
	await page.reload()
	await page.getByRole('tab', { name: m.appearance, exact: true }).click()
	await expect(page.getByLabel(m.colorTheme, { exact: true })).toHaveValue(
		chosen,
	)
	// Returning to System clears the override and follows subsequent OS changes.
	await page.getByLabel(m.colorTheme, { exact: true }).selectOption('system')
	await page.emulateMedia({ colorScheme: 'dark' })
	await expect(page.locator('html')).toHaveClass('dark')
	await page.emulateMedia({ colorScheme: 'light' })
	await expect(page.locator('html')).toHaveClass('')
	await page.reload()
	await page.getByRole('tab', { name: m.appearance, exact: true }).click()
	await expect(page.getByLabel(m.colorTheme, { exact: true })).toHaveValue(
		'system',
	)
	await page
		.getByRole('link', { name: m.backToSubscriptions, exact: true })
		.click()
	await expect(
		page.getByRole('navigation', { name: m.mainNavigation }),
	).toBeVisible()
})

test(
	'Appearance keeps the native and reader color schemes in sync',
	{ tag: '@visual' },
	async ({ page, isMobile }, testInfo) => {
		// The browser preference works even when account settings cannot load.
		await page.route('**/api/settings', (route) =>
			route.fulfill({ status: 503, json: { error: 'unavailable' } }),
		)
		await page.emulateMedia({ colorScheme: 'dark' })
		const openAppearance = async () => {
			await openSettings(page, isMobile)
			await page.getByRole('tab', { name: m.appearance, exact: true }).click()
		}
		await openAppearance()
		const picker = page.getByLabel(m.colorTheme, { exact: true })
		const meta = page.locator('meta[name="color-scheme"]')
		const root = page.locator('html')
		const expectScheme = async (preference: string, dark: boolean) => {
			await expect(meta).toHaveAttribute('content', preference)
			await expect(root).toHaveClass(dark ? 'dark' : '')
			const nativeTextColor = await page.evaluate(() => {
				const probe = document.createElement('span')
				probe.style.color = 'CanvasText'
				document.body.append(probe)
				const color = getComputedStyle(probe).color
				probe.remove()
				return color
			})
			expect(nativeTextColor).toBe(dark ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)')
		}

		await expect(picker).toHaveValue('system')
		await expectScheme('light dark', true)
		await page.screenshot({ path: testInfo.outputPath('appearance-dark.png') })
		await picker.selectOption('light')
		await expectScheme('light', false)
		await page.screenshot({ path: testInfo.outputPath('appearance-light.png') })
		await openAppearance()
		await expect(picker).toHaveValue('light')
		await expectScheme('light', false)

		await page.emulateMedia({ colorScheme: 'light' })
		await picker.selectOption('dark')
		await expectScheme('dark', true)
		await picker.selectOption('system')
		await expectScheme('light dark', false)
		await page.emulateMedia({ colorScheme: 'dark' })
		await expectScheme('light dark', true)
	},
)

async function openSettings(page: Page, isMobile: boolean) {
	await page.goto(sourceUrl)
	await page
		.getByRole('button', {
			name: isMobile ? m.more : m.accountMenu,
			exact: true,
		})
		.click()
	await page.getByRole('menuitem', { name: m.settings, exact: true }).click()
}

test('settings Data tab downloads subscriptions and all data', async ({
	page,
	isMobile,
}, testInfo) => {
	await openSettings(page, isMobile)
	await page.getByRole('tab', { name: m.data, exact: true }).click()
	await expect(
		page.getByRole('tab', { name: m.data, exact: true }),
	).toHaveAttribute('data-state', 'active')
	await expect(
		page.getByRole('tab', { name: m.general, exact: true }),
	).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
	await page.screenshot({ path: testInfo.outputPath('settings-data.png') })
	const opml = page.waitForEvent('download')
	await page.getByRole('button', { name: m.downloadOpml }).click()
	expect((await opml).suggestedFilename()).toBe(
		'media-crawler-subscriptions-2026-11-19.opml',
	)
	const json = page.waitForEvent('download')
	await page.getByRole('button', { name: m.downloadJson }).click()
	expect((await json).suggestedFilename()).toBe(
		'media-crawler-export-2026-11-19.json',
	)
})

test(
	'the OPML download names the Sources without a feed, and only then',
	{ tag: '@visual' },
	async ({ page, isMobile }, testInfo) => {
		const links = ['Telegram News', 'Ghostly & friends', 'ninja']
		let outlines = links
			.map((name) => name.replace('&', '&amp;'))
			.map((name) => `<outline type="link" text="${name}" url="https://a.b"/>`)
		const feed = '<outline type="rss" text="Has feed" xmlUrl="https://a.b/f"/>'
		await page.route('**/api/account/export/subscriptions', (route) =>
			route.fulfill({
				contentType: 'text/x-opml; charset=utf-8',
				body: `<opml version="2.0"><body><outline text="Topic">${outlines.join('')}</outline>${feed}</body></opml>`,
			}),
		)
		await openSettings(page, isMobile)
		await page.getByRole('tab', { name: m.data, exact: true }).click()
		const download = page.getByRole('button', { name: m.downloadOpml })
		const note = page.getByText(m.exportedAsLinks(links))
		await download.click()
		await expect(note).toBeVisible()
		await page.screenshot({
			path: testInfo.outputPath('settings-data-links.png'),
		})
		outlines = []
		const again = page.waitForEvent('download')
		await download.click()
		await again
		await expect(download).toBeEnabled()
		await expect(page.locator('#export-subscriptions-note')).toHaveText('')
	},
)

test('settings Account tab deletes the account only after the email is typed', async ({
	page,
	isMobile,
}, testInfo) => {
	await openSettings(page, isMobile)
	await page.getByRole('tab', { name: m.account, exact: true }).click()
	await expect(
		page.getByRole('tab', { name: m.general, exact: true }),
	).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
	await expect(page.getByText('reader@local.test')).toBeVisible()
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= window.innerWidth,
		),
	).toBe(true)
	await page.screenshot({ path: testInfo.outputPath('settings-account.png') })
	await page.getByRole('button', { name: m.deleteAccount, exact: true }).click()
	const dialog = page.getByRole('dialog', { name: m.deleteAccountQuestion })
	await expect(dialog).toBeVisible()
	const confirm = dialog.getByRole('button', { name: m.deletePermanently })
	await expect(confirm).toBeDisabled()
	const field = dialog.getByLabel(m.typeEmailToConfirm('reader@local.test'))
	await field.fill('someone@else.test')
	await expect(confirm).toBeDisabled()
	await page.screenshot({
		path: testInfo.outputPath('settings-delete-dialog.png'),
	})
	// The typed email stays while the dialog animates closed (DESIGN.md → Dialogs).
	const frames = watchDialogClosing(page)
	await dialog.getByRole('button', { name: m.keepAccount }).click()
	expect(await frames).toHaveLength(1)
	await expect(dialog).toBeHidden()
	await page.getByRole('button', { name: m.deleteAccount, exact: true }).click()
	await expect(field).toHaveValue('')
	await field.fill(' Reader@Local.test ')
	await confirm.click()
	await expect(page).toHaveURL(/\/sign-in$/)
	await expect(
		page.getByRole('textbox', { name: m.emailAddress }),
	).toBeVisible()
	await expect(
		page.getByRole('navigation', { name: m.mainNavigation }),
	).toHaveCount(0)
})

test.describe('unread badge on Subscriptions', () => {
	const subscriptions = (page: Page) =>
		page
			.getByRole('navigation', { name: m.mainNavigation })
			.getByRole('link', { name: startsWith(m.subscriptions) })

	test('shows the count and follows read actions', async ({
		page,
		isMobile,
	}, info) => {
		await page.goto(sourceUrl)
		const link = subscriptions(page)
		await expect(link).toHaveAccessibleName(m.unreadCount(m.subscriptions, 4))
		await expect(link.locator('[data-count-badge]')).toHaveText(/^4/)
		await page.screenshot({ path: info.outputPath('unread-badge.png') })
		await page.goto(`${sourceUrl}&post=craft`)
		if (isMobile) {
			await page
				.locator('article')
				.getByRole('button', { name: startsWith(m.postOptions(ANY)) })
				.click()
			await page
				.getByRole('menuitem', { name: m.markRead, exact: true })
				.click()
		} else {
			await page.getByRole('button', { name: m.markRead, exact: true }).click()
		}
		await expect(link).toHaveAccessibleName(m.unreadCount(m.subscriptions, 3))
	})

	test('caps above 99 and keeps the exact number accessible', async ({
		page,
	}, info) => {
		await readerFixture(page, { unreadTotal: 120 })
		await page.goto(sourceUrl)
		const link = subscriptions(page)
		await expect(link).toHaveAccessibleName(m.unreadCount(m.subscriptions, 120))
		await expect(link.locator('[data-count-badge]')).toContainText('99+')
		await link.focus()
		await expect(page.locator('[data-tooltip-content]')).toContainText(
			m.unreadCount(m.subscriptions, 120),
		)
		await page.screenshot({ path: info.outputPath('unread-badge-capped.png') })
	})

	test('is hidden at zero', async ({ page }) => {
		await readerFixture(page, { unreadTotal: 0 })
		await page.goto(sourceUrl)
		await expect(subscriptions(page)).toHaveAccessibleName(m.subscriptions)
		await expect(page.locator('[data-count-badge]')).toHaveCount(0)
	})
})

for (const emptyFeeds of [false, true])
	test(`the Subscriptions column keeps its fixed width in every view${
		emptyFeeds ? ' of an empty library' : ''
	}`, async ({ page, isMobile }, info) => {
		test.skip(isMobile, 'Mobile shows one view at a time.')
		await readerFixture(page, { emptyFeeds, returning: true })
		const column = page.getByRole('complementary', {
			name: m.subscriptions,
			exact: true,
		})
		const widths: Record<string, number> = {}
		for (const view of ['', 'favorite', 'later']) {
			await page.goto(view ? `/?source=${view}` : '/')
			await expect(
				emptyFeeds
					? column.getByRole('heading', { name: m.noSubscriptionsYet })
					: column.getByRole('link').first(),
			).toBeVisible()
			const name = view || 'subscriptions'
			widths[name] = (await column.boundingBox())!.width
			await page.screenshot({
				path: info.outputPath(
					`column-${name}${emptyFeeds ? '-empty' : ''}.png`,
				),
			})
		}
		expect(widths.subscriptions).toBe(widths.favorite)
		expect(widths.subscriptions).toBe(widths.later)
		expect(widths.subscriptions).toBeLessThan(page.viewportSize()!.width / 2)
	})

test(
	'Post actions use the app tooltip, never a native title',
	{ tag: '@visual' },
	async ({ page, isMobile }, info) => {
		await page.goto(sourceUrl)
		const tooltip = page.locator('[data-tooltip-content]')
		const title = 'The quiet craft of maintaining software'
		const options = page
			.getByRole('region', { name: m.posts })
			.getByRole('button', { name: m.postOptions(title) })
		if (isMobile) {
			// Touch never opens a hover tooltip, so a tap goes straight to the menu.
			await options.tap()
			await expect(page.getByRole('menu')).toBeVisible()
			await expect(tooltip).toHaveCount(0)
			return
		}
		await options.hover()
		await expect(tooltip).toHaveText(m.postActions)
		await page.screenshot({
			path: info.outputPath('tooltip-post-row-hover.png'),
		})
		await page.mouse.move(0, 0)
		await page.getByRole('link', { name: m.openPost(title) }).click()
		const article = page.locator('article')
		await expect(article.getByRole('heading', { level: 1 })).toBeVisible()
		const markRead = article.getByRole('button', {
			name: whole([m.markRead, m.markUnread]),
		})
		const controls = [
			article.getByRole('link', { name: m.backToPosts, exact: true }),
			article.getByRole('button', { name: startsWith(m.favorite) }),
			article.getByRole('button', {
				name: startsWith([m.savedForLater, m.later]),
			}),
			markRead,
			article.getByRole('link', { name: m.openOriginal, exact: true }),
		]
		for (const control of controls) {
			await control.hover()
			await expect(tooltip).toBeVisible()
			// The accessible name is announced once: no description repeats it.
			await expect(control).not.toHaveAttribute('aria-describedby', /.+/)
			await page.mouse.move(0, 0)
			await expect(tooltip).toHaveCount(0)
			await control.focus()
			await expect(tooltip).toBeVisible()
			await page.keyboard.press('Escape')
			await expect(tooltip).toHaveCount(0)
		}
		await markRead.hover()
		await expect(tooltip).toBeVisible()
		await page.screenshot({
			path: info.outputPath('tooltip-reader-hover.png'),
		})
		await page.mouse.move(0, 0)
		await markRead.focus()
		// The label, then its key hint (m).
		await expect(tooltip).toHaveText(whole([m.markRead, m.markUnread], 'm'))
		await page.screenshot({
			path: info.outputPath('tooltip-reader-focus.png'),
		})
		await expect(page.locator('[title]:not(iframe):not(abbr)')).toHaveCount(0)
	},
)

test(
	'sort, refresh and rail controls show the app tooltip',
	{ tag: '@visual' },
	async ({ page, isMobile }, info) => {
		await page.goto(sourceUrl)
		await expect(page.locator('[title]:not(iframe):not(abbr)')).toHaveCount(0)
		if (isMobile) return
		const tooltip = page.locator('[data-tooltip-content]')
		await page.getByRole('button', { name: m.sortPosts }).hover()
		await expect(tooltip).toBeVisible()
		await page.screenshot({ path: info.outputPath('tooltip-sort-hover.png') })
		await page.mouse.move(0, 0)
		// The fixture is cooling down: the button is aria-disabled (not disabled),
		// so hover and keyboard focus both show why, and screen readers hear it.
		const refresh = page.getByRole('button', {
			name: startsWith(m.refreshIn(ANY)),
		})
		await expect(refresh).toHaveAttribute('aria-disabled', 'true')
		await expect(refresh).not.toHaveAttribute('disabled', /.*/)
		await refresh.focus()
		await expect(refresh).toBeFocused()
		await expect(tooltip).toContainText(startsWith(m.availableAt(ANY)))
		await expect(refresh).toHaveAccessibleDescription(
			startsWith(m.availableAt(ANY)),
		)
		await page.keyboard.press('Escape')
		await expect(tooltip).toHaveCount(0)
		await page.mouse.move(0, 0)
		await refresh.hover()
		await expect(tooltip).toContainText(startsWith(m.availableAt(ANY)))
		await page.screenshot({
			path: info.outputPath('tooltip-refresh-hover.png'),
		})
		// An inert button sends nothing: click, Enter and Space all do nothing.
		let refreshes = 0
		await page.route('**/api/feed/refresh', (route) => {
			refreshes += 1
			return route.fulfill({ json: { ok: true } })
		})
		await refresh.click({ force: true })
		await refresh.focus()
		await page.keyboard.press('Enter')
		await page.keyboard.press('Space')
		// Settle deterministically: a round-trip through the page and two frames
		// means every handler for the input above has run and any request it
		// would send has reached the route.
		await page.evaluate(
			() =>
				new Promise<void>((resolve) =>
					requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
				),
		)
		expect(refreshes).toBe(0)
		await page.mouse.move(0, 0)
		const later = page
			.getByRole('navigation', { name: m.mainNavigation })
			.getByRole('link', { name: m.later, exact: true })
		await later.focus()
		// The label, then its key hint (g then l).
		await expect(tooltip).toHaveText(whole(m.later, 'g', m.shortcuts.then, 'l'))
		await expect(later).not.toHaveAttribute('aria-describedby', /.+/)
		await page.screenshot({ path: info.outputPath('tooltip-rail-focus.png') })
	},
)

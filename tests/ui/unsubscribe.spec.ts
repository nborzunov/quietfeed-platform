import { expect, test, type Page } from '@playwright/test'
import { fixtureOrigin, readerFixture } from './fixtures.ts'
import { m } from '../copy'

type Result = {
	ok: true
	purpose: 'source_email' | 'digest_email'
	rssLink?: string
	feedTitle?: string
}

const sourceResult: Result = {
	ok: true,
	purpose: 'source_email',
	rssLink: 'https://increment.com/feed',
	feedTitle: 'Increment',
}

/**
 * Intercepts the unsubscribe API only: the page and the API share `/unsubscribe`,
 * so browser navigations to the page must reach the app.
 */
async function unsubscribeApi(
	page: Page,
	options: {
		result?: Result
		invalid?: boolean
		failApplyOnce?: boolean
	} = {},
) {
	const calls: string[] = []
	let failApply = options.failApplyOnce ?? false
	await page.route(
		(url) =>
			url.origin === fixtureOrigin &&
			url.pathname.startsWith('/api/unsubscribe'),
		async (route) => {
			const request = route.request()
			calls.push(request.method())
			if (options.invalid)
				return route.fulfill({
					status: 400,
					json: {
						error: 'invalid-token',
						message: 'This unsubscribe link is not valid',
					},
				})
			if (request.method() === 'POST' && failApply) {
				failApply = false
				return route.fulfill({
					status: 503,
					json: { error: 'unavailable', message: 'The API failed.' },
				})
			}
			return route.fulfill({ json: options.result ?? sourceResult })
		},
	)
	return calls
}

async function capture(page: Page, path: string) {
	await page.evaluate(() => document.fonts.ready)
	await page.screenshot({ path, animations: 'disabled' })
}

test(
	'review email unsubscribe states',
	{ tag: '@visual' },
	async ({ page }, info) => {
		await readerFixture(page, { signedOut: true })
		const calls = await unsubscribeApi(page)

		await page.goto('/unsubscribe?token=signed.token')
		await expect(
			page.getByRole('heading', {
				level: 1,
				name: m.emailUnsubscribeSourceQuestion('Increment'),
			}),
		).toBeVisible()
		expect(calls).toEqual(['GET'])
		await capture(page, info.outputPath('unsubscribe-source-confirm.png'))

		await page
			.getByRole('button', { name: m.emailUnsubscribeStopEmails })
			.click()
		await expect(
			page.getByRole('heading', {
				level: 1,
				name: m.emailUnsubscribeSourceDone,
			}),
		).toBeVisible()
		await expect(
			page.getByText(m.emailUnsubscribeSourceDoneDescription('Increment')),
		).toBeVisible()
		await expect(
			page.getByRole('link', { name: m.emailUnsubscribeManageNotifications }),
		).toHaveAttribute('href', '/settings?tab=notifications')
		expect(calls).toEqual(['GET', 'POST'])
		await capture(page, info.outputPath('unsubscribe-source-done.png'))
	},
)

test(
	'review digest unsubscribe and invalid link states',
	{ tag: '@visual' },
	async ({ page }, info) => {
		await readerFixture(page, { signedOut: true })
		await unsubscribeApi(page, {
			result: { ok: true, purpose: 'digest_email' },
		})
		await page.goto('/unsubscribe?token=signed.token')
		await expect(
			page.getByRole('heading', {
				level: 1,
				name: m.emailUnsubscribeDigestQuestion,
			}),
		).toBeVisible()
		await capture(page, info.outputPath('unsubscribe-digest-confirm.png'))

		await page.unrouteAll({ behavior: 'ignoreErrors' })
		await readerFixture(page, { signedOut: true })
		await unsubscribeApi(page, { invalid: true })
		await page.goto('/unsubscribe?token=tampered')
		await expect(
			page.getByRole('heading', { level: 1, name: m.emailUnsubscribeInvalid }),
		).toBeVisible()
		await expect(page.getByRole('button')).toHaveCount(0)
		await capture(page, info.outputPath('unsubscribe-invalid.png'))
	},
)

test('a link without a token is invalid without calling the API', async ({
	page,
}) => {
	await readerFixture(page, { signedOut: true })
	const calls = await unsubscribeApi(page)
	await page.goto('/unsubscribe')
	await expect(
		page.getByRole('heading', { level: 1, name: m.emailUnsubscribeInvalid }),
	).toBeVisible()
	expect(calls).toEqual([])
})

test('a failed unsubscribe keeps the question and Try again applies it', async ({
	page,
}) => {
	await readerFixture(page, { signedOut: true })
	const calls = await unsubscribeApi(page, { failApplyOnce: true })
	await page.goto('/unsubscribe?token=signed.token')
	await page.getByRole('button', { name: m.emailUnsubscribeStopEmails }).click()
	await expect(page.getByRole('status')).toHaveText(m.errors.unavailable)
	await expect(
		page.getByRole('heading', {
			level: 1,
			name: m.emailUnsubscribeSourceQuestion('Increment'),
		}),
	).toBeVisible()
	await page.getByRole('button', { name: m.retry }).click()
	await expect(
		page.getByRole('heading', { level: 1, name: m.emailUnsubscribeSourceDone }),
	).toBeVisible()
	expect(calls).toEqual(['GET', 'POST', 'POST'])
})

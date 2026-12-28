import type { Page } from './test'
import { readerFixture } from './fixtures'
import { expect, mockProblems, offContract, rawServerText, test } from './test'

/*
 * The mocks' own guard (see `test.ts`): an `/api` answer the real API could not
 * give fails the test that mocks it.
 */

test.describe('what counts as an answer the API gives', () => {
	const feed = {
		rssLink: 'https://increment.com/feed',
		feedTitle: 'Increment',
		postCount: 3,
		unreadCount: 2,
		notify: false,
		notifyEmail: false,
		notifyPush: false,
	}
	const feeds = (...feeds: object[]) => ({ json: { ok: true, feeds } })

	test('a body its contract describes, as JSON or as text', () => {
		expect(mockProblems('GET', '/feed', feeds(feed))).toEqual([])
		expect(
			mockProblems('GET', '/feed', {
				body: JSON.stringify(feeds(feed).json),
			}),
		).toEqual([])
		expect(
			mockProblems('POST', '/notifications/n%201/read', {
				json: {
					ok: true,
					notificationId: 'n 1',
					readAt: '2026-11-19T09:00:00Z',
					unreadCount: 0,
					unreadSequence: 1,
				},
			}),
		).toEqual([])
	})

	test('a missing, renamed or extra field is named with its place', () => {
		const { unreadCount, ...missing } = feed
		expect(mockProblems('GET', '/feed', feeds(feed, missing))).toEqual([
			expect.stringContaining('feeds.1.unreadCount'),
		])
		expect(
			mockProblems('GET', '/feed', feeds({ ...feed, unread: unreadCount })),
		).toEqual(['feeds.0.unread: not in the contract'])
		expect(mockProblems('GET', '/feed', { json: { feeds: [] } })).toEqual([
			expect.stringContaining('ok:'),
		])
	})

	test('a failure carries one of the API codes and nothing else', () => {
		const answer = (status: number, json: object) =>
			mockProblems('GET', '/feed', { status, json })
		expect(answer(503, { error: 'unavailable' })).toEqual([])
		expect(answer(503, { error: 'unavailable', message: 'Down' })).toEqual([
			'message: not in the contract',
		])
		expect(answer(500, {})).toEqual([expect.stringContaining('error:')])
		expect(answer(500, { error: 'oops' })).toEqual([
			expect.stringContaining('error:'),
		])
		// The preview limit's own body also says when to try again.
		const limited = {
			status: 429,
			json: { error: 'rate-limited', retryAt: '2026-11-19T09:02:00.000Z' },
		}
		expect(mockProblems('POST', '/feed/preview', limited)).toEqual([])
		expect(mockProblems('GET', '/feed', limited)).toEqual([
			'retryAt: not in the contract',
		])
	})

	test('text where JSON belongs is refused, except in a file download', () => {
		expect(
			mockProblems('GET', '/feed', { status: 502, body: 'Bad Gateway' }),
		).toEqual(['the body is not JSON'])
		expect(
			mockProblems('GET', '/account/export/subscriptions', { body: '<opml/>' }),
		).toEqual([])
	})

	test('a route or success status without a contract is refused', () => {
		expect(mockProblems('GET', '/nowhere', { json: {} })).toEqual([
			'no contract describes this route',
		])
		expect(
			mockProblems('GET', '/feed', { status: 204, json: feeds(feed).json }),
		).toEqual(['the contract has no 204 answer'])
	})
})

test.describe('a mock that breaks its contract fails its test', () => {
	const call = (page: Page, path: string) =>
		page.evaluate(async (path) => {
			await fetch(path)
		}, `/api${path}`)

	test.describe('caught', () => {
		// Each case expects its own failure: passing would mean the guard missed it.
		test('a success in a spec’s own route', async ({ page }) => {
			test.fail()
			await readerFixture(page)
			await page.route('**/api/feed/unread-total*', (route) =>
				route.fulfill({ json: { ok: true, unread: 3 } }),
			)
			await page.goto('/help')
			await call(page, '/feed/unread-total?userId=visual-review')
		})

		test('an error in a spec’s own route', async ({ page }) => {
			test.fail()
			await readerFixture(page)
			await page.route('**/api/feed/unread-total*', (route) =>
				route.fulfill({
					status: 503,
					json: { error: 'unavailable', message: 'Down' },
				}),
			)
			await page.goto('/help')
			await call(page, '/feed/unread-total?userId=visual-review')
		})

		test('a route set on the whole context', async ({ context, page }) => {
			test.fail()
			await context.route('**/api/auth/me', (route) =>
				route.fulfill({ status: 401, json: {} }),
			)
			await page.goto('/help')
			await call(page, '/auth/me')
		})

		test('an opt-out the mock doesn’t need', async ({ page }) => {
			test.fail()
			await readerFixture(page)
			await page.route('**/api/auth/me', (route) =>
				route.fulfill(
					offContract('not true', {
						status: 401,
						json: { error: 'signed-out' },
					}),
				),
			)
			await page.goto('/help')
			await call(page, '/auth/me')
		})
	})

	test('an explicit opt-out passes, and other hosts are not the API', async ({
		page,
	}) => {
		await readerFixture(page)
		await page.route('**/api/feed/unread-total*', (route) =>
			route.fulfill(
				rawServerText({
					status: 500,
					json: { error: 'internal', message: 'relation does not exist' },
				}),
			),
		)
		await page.route('https://example.com/**', (route) =>
			route.fulfill({ contentType: 'text/html', body: 'anything' }),
		)
		await page.goto('/help')
		await call(page, '/feed/unread-total?userId=visual-review')
		// A document: the page's own security policy forbids fetching other hosts.
		await page.goto('https://example.com/api/feed')
		await expect(page.getByText('anything')).toBeVisible()
	})
})

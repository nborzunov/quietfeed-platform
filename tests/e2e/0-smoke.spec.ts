import { randomUUID } from 'node:crypto'
import { eventually, expect, test } from './support/fixtures'
import { m, startsWith } from '../copy'

/*
 * The smoke test CI runs (`pnpm test:smoke`): the web app and the real API agree
 * from signing in to a kept change. Everything goes through the interface, and
 * nothing waits for the crawler or a schedule, so it stays short and steady.
 */

test(
	'a reader signs in, follows a Source, opens a Post, and what they changed is still there after a reload',
	{ tag: '@smoke' },
	async ({ page, stack }) => {
		const email = `smoke-${randomUUID().slice(0, 8)}@example.com`
		await page.goto('/sign-in')
		await page.getByRole('textbox', { name: m.emailAddress }).fill(email)
		await page.getByRole('button', { name: m.sendSignInCode }).click()
		const code = await eventually(() => {
			const found = stack.signInCode(email)
			if (!found) throw new Error('no sign-in code yet')
			return found
		})
		await page.getByRole('textbox', { name: m.sixDigitCode }).fill(code)
		await page.getByRole('button', { name: m.signIn, exact: true }).click()

		// An empty library offers the first Subscription.
		await page
			.locator('.empty-state:visible')
			.getByRole('button', { name: m.addASubscription })
			.click()
		const dialog = page.getByRole('dialog')
		await dialog
			.getByRole('textbox', { name: m.linkToSubscribe })
			.fill(stack.feeds.create('smoke', 3))
		await dialog.getByRole('button', { name: m.continue, exact: true }).click()
		await expect(
			dialog.getByRole('heading', { name: 'Fixture smoke' }),
		).toBeVisible()
		await dialog.getByRole('button', { name: m.subscribe, exact: true }).click()
		await expect(dialog).toHaveCount(0)

		const posts = page.getByRole('region', { name: m.posts })
		await expect(
			posts.getByRole('heading', { name: 'Fixture smoke' }),
		).toBeVisible()
		await expect(posts.getByText(m.postCount(3), { exact: true })).toBeVisible()
		await page.getByRole('link', { name: m.openPost('smoke story 2') }).click()
		await expect(
			page.locator('article').getByText('About smoke story 2.'),
		).toBeVisible()

		await page.getByRole('button', { name: m.later, exact: true }).click()
		await expect(
			page.getByRole('button', { name: m.savedForLater }),
		).toBeVisible()
		// Posts found before subscribing start read, so the toggle offers unread.
		await page.getByRole('button', { name: m.markUnread }).click()
		const badge = page.getByRole('link', {
			name: m.unreadCount(m.subscriptions, 1),
		})
		await expect(badge).toBeVisible()

		await page.goto('/?source=later')
		await expect(badge).toBeVisible()
		await expect(
			posts.getByRole('link', { name: startsWith(m.openPost('smoke story')) }),
		).toHaveAccessibleName(m.openPost('smoke story 2'))
	},
)

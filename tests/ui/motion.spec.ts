import { test, expect, type Locator } from '@playwright/test'
import { readerFixture } from './fixtures'

/** Names of the CSS animations on `locator` and its descendants. */
function animationNames(locator: Locator) {
	return locator.evaluate((element) =>
		element
			.getAnimations({ subtree: true })
			.map((animation) =>
				animation instanceof CSSAnimation ? animation.animationName : '',
			)
			.filter(Boolean),
	)
}

for (const reducedMotion of ['no-preference', 'reduce'] as const)
	test.describe(`motion with ${reducedMotion}`, () => {
		test.use({ reducedMotion })

		test('empty states stage their illustration and Kind lists slide in', async ({
			page,
			isMobile,
		}) => {
			test.skip(isMobile, 'The same CSS runs on mobile.')
			await readerFixture(page, { emptyPosts: true })
			await page.goto('/?source=later')
			const empty = page
				.getByRole('region', { name: 'Posts' })
				.locator('.empty-state')
			await expect(empty).toBeVisible()
			const staged = await animationNames(empty)
			const column = page.getByRole('complementary', {
				name: 'Subscriptions',
				exact: true,
			})
			await column.getByRole('tab', { name: /^Video:/ }).click()
			const panel = column.getByRole('tabpanel')
			await expect(panel).toContainText('Practical Engineering')
			const kind = await panel.evaluate((element) =>
				element
					.getAnimations()
					.map((animation) =>
						animation instanceof CSSAnimation ? animation.animationName : '',
					),
			)
			if (reducedMotion === 'reduce') {
				expect(staged).toEqual([])
				expect(kind).toEqual([])
			} else {
				expect(staged).toEqual(
					expect.arrayContaining([
						'empty-ground-in',
						'empty-surface-in',
						'empty-draw-in',
						'empty-accent-in',
					]),
				)
				expect(kind).toEqual(['kind-in'])
			}
		})
	})

import { test, expect, type Locator } from '@playwright/test'
import { readerFixture } from './fixtures'
import { m, startsWith } from '../copy'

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
				.getByRole('region', { name: m.posts })
				.locator('.empty-state')
			await expect(empty).toBeVisible()
			const staged = await animationNames(empty)
			const column = page.getByRole('complementary', {
				name: m.subscriptions,
				exact: true,
			})
			await column.getByRole('tab', { name: startsWith(`${m.video}:`) }).click()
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

test('every empty state sits in a positioned container, so its exit stays in place', async ({
	page,
}) => {
	await readerFixture(page, { emptyPosts: true, emptyFeeds: true })
	for (const path of ['/?source=later', '/?source=favorite', '/']) {
		await page.goto(path)
		const states = page.locator('.empty-state')
		await expect(states.first()).toBeAttached()
		const parents = await states.evaluateAll((elements) =>
			elements.map((element) => {
				const parent = element.parentElement
				return parent ? getComputedStyle(parent).position : 'none'
			}),
		)
		expect(parents.length).toBeGreaterThan(0)
		for (const position of parents) expect(position).not.toBe('static')
	}
})

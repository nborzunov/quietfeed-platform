import { expect, test, type Page } from '@playwright/test'
import { readerFixture } from './fixtures'
import { m } from '../copy'

/**
 * The tooltip timing rule (DESIGN.md → Tooltips, `tooltip-timing.ts`): the
 * first tooltip waits, a neighbour opens at once while one was just showing,
 * and after a pause off every trigger the next one waits again.
 */

/** Milliseconds from the pointer entering `name` until its tooltip is in the page. */
async function openDelay(page: Page, name: string): Promise<number> {
	const link = page
		.getByRole('navigation', { name: m.mainNavigation })
		.getByRole('link', { name, exact: true })
	const box = (await link.boundingBox())!
	await link.evaluate((element) => {
		const probe = window as unknown as { tipDelay?: Promise<number> }
		probe.tipDelay = new Promise((resolve) => {
			element.addEventListener(
				'pointerenter',
				() => {
					const entered = performance.now()
					const seen = () =>
						document.querySelector('[data-tooltip-content]')?.textContent
					const observer = new MutationObserver(() => {
						if (!seen()?.includes(element.getAttribute('aria-label') ?? ''))
							return
						observer.disconnect()
						resolve(performance.now() - entered)
					})
					observer.observe(document.body, { childList: true, subtree: true })
				},
				{ once: true },
			)
		})
	})
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
	return page.evaluate(
		() => (window as unknown as { tipDelay: Promise<number> }).tipDelay,
	)
}

test('the first tooltip waits; its neighbour opens at once; a pause resets it', async ({
	page,
	isMobile,
}) => {
	test.skip(isMobile, 'Tooltips open on hover only with a mouse')
	await readerFixture(page)
	await page.goto('/')
	await expect(
		page.getByRole('heading', { level: 1, name: m.newPosts }),
	).toBeVisible()
	await page.mouse.move(700, 600)

	expect(await openDelay(page, m.favorites)).toBeGreaterThanOrEqual(350)
	expect(await openDelay(page, m.later)).toBeLessThan(100)

	await page.mouse.move(700, 600)
	await page.waitForTimeout(800)
	expect(await openDelay(page, m.favorites)).toBeGreaterThanOrEqual(350)
})

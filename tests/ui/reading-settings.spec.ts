import { expect, test, type Page } from './test'
import { readerFixture, source } from './fixtures'
import { m } from '../copy'

/** Reading settings: the font and text size of an open Post's body. */

const look = (page: Page, selector: string) =>
	page
		.locator(selector)
		.first()
		.evaluate((element) => {
			const style = getComputedStyle(element)
			return {
				size: Number.parseFloat(style.fontSize),
				serif: style.fontFamily.includes('Georgia'),
			}
		})

test(
	'the font and text size show in the preview, stay after a reload and change only the Post body',
	{ tag: '@visual' },
	async ({ page }, info) => {
		await readerFixture(page)
		await page.goto('/settings?tab=appearance')
		const preview = '[data-reading-preview] .prose'
		const label = '[data-reading-preview] > p'
		const heading = `${preview} h3`
		const before = {
			text: await look(page, preview),
			heading: await look(page, heading),
			label: await look(page, label),
		}
		expect(before.text).toEqual({ size: 18, serif: false })

		await page.getByLabel(m.reading.font, { exact: true }).selectOption('serif')
		await page.getByLabel(m.reading.size, { exact: true }).selectOption('5')
		// Polled: with reduced motion a computed size still lags by one frame.
		await expect
			.poll(async () => Math.round((await look(page, preview)).size))
			.toBe(24)
		const after = await look(page, preview)
		expect(after.serif).toBe(true)
		// The heading grows with the text; the rest of the page doesn't.
		expect((await look(page, heading)).size).toBeCloseTo(
			(before.heading.size * 24) / 18,
			0,
		)
		expect(await look(page, label)).toEqual(before.label)
		await page
			.locator('[data-reading-preview]')
			.screenshot({ path: info.outputPath('reading-preview.png') })
		await page.screenshot({ path: info.outputPath('reading-settings.png') })

		await page.goto(`/?source=${encodeURIComponent(source)}`)
		await page
			.locator('[data-post-id]')
			.first()
			.getByRole('link')
			.first()
			.click()
		await expect.poll(() => look(page, '[data-reader] .prose')).toEqual(after)
		await page.screenshot({ path: info.outputPath('reading-post.png') })
	},
)

test('reading settings are on the page before the app starts, signed out too', async ({
	page,
}) => {
	await readerFixture(page, { signedOut: true })
	await page.goto('/settings')
	await page.getByRole('tab', { name: m.appearance, exact: true }).click()
	await page.getByLabel(m.reading.size, { exact: true }).selectOption('4')
	// Without the app's scripts, only the inline script can have set it.
	await page.route('**/*', (route) =>
		route.request().resourceType() === 'script'
			? route.abort()
			: route.fallback(),
	)
	await page.reload({ waitUntil: 'domcontentloaded' })
	await expect(page.locator('html')).toHaveAttribute('data-reading-size', '4')
})

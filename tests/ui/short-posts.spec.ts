import { expect, test } from '@playwright/test'
import { readerFixture, source } from './fixtures'
import { m } from '../copy'

const title =
	'We spent the winter repairing the old footbridge by the mill, one…'
const picture = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#7c9a92"/></svg>')}`

test('a short social Post opens as its text, without a headline @visual', async ({
	page,
}, testInfo) => {
	await page.route('https://cdn.example.com/bridge.jpg', (route) =>
		route.fulfill({
			contentType: 'image/svg+xml',
			body: decodeURIComponent(picture.split(',')[1]!),
		}),
	)
	await readerFixture(page, {
		shortPost: {
			title,
			contentSnippet:
				'…plank at a time, and today it opened again. Come and walk across it this weekend.',
			content:
				'<p>We spent the winter repairing the old footbridge by the mill, one plank at a time, and today it opened again.</p><p>Come and walk across it this weekend. <a href="https://example.com/mill">example.com/mill</a></p><p><img src="https://cdn.example.com/bridge.jpg" alt="The footbridge" width="1200" height="800"></p><p><strong>Mill Trust</strong></p><blockquote><p>Thank you to every volunteer.</p></blockquote>',
		},
	})
	await page.goto(`/?source=${encodeURIComponent(source)}`)
	const list = page.getByRole('region', { name: m.posts })
	await expect(list.getByText(title)).toBeVisible()
	await expect(list.getByText(/^…plank at a time/)).toBeVisible()
	await page.screenshot({ path: testInfo.outputPath('short-post-list.png') })

	await list.getByRole('link', { name: m.openPost(title) }).click()
	const reader = page.locator('[data-reader]')
	await expect(reader.getByText(/today it opened again/)).toBeVisible()
	// Screen readers keep the heading; on screen the text is said once.
	const heading = reader.getByRole('heading', { level: 1 })
	await expect(heading).toHaveText(title)
	expect((await heading.boundingBox())!.width).toBeLessThanOrEqual(1)
	await expect(
		reader.getByRole('img', { name: 'The footbridge' }),
	).toBeVisible()
	await page.screenshot({ path: testInfo.outputPath('short-post.png') })
})

test('an article keeps its headline', async ({ page }) => {
	await readerFixture(page)
	await page.goto(`/?source=${encodeURIComponent(source)}&post=craft`)
	const heading = page
		.locator('[data-reader]')
		.getByRole('heading', { level: 1 })
	expect((await heading.boundingBox())!.width).toBeGreaterThan(100)
})

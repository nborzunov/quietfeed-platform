import { expect, test } from './test'
import { readerFixture, source } from './fixtures'
import { ANY, m, startsWith } from '../copy'

/** Copy link and Share: a Post's original link, from its row and from the open Post. */

const sourceUrl = `/?source=${encodeURIComponent(source)}`

test('Copy link copies the original link from a row and from the open Post', async ({
	page,
}) => {
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
	await readerFixture(page)
	await page.goto(sourceUrl)
	const clipboard = () => page.evaluate(() => navigator.clipboard.readText())
	const toast = page.locator('[data-toast="success"]')

	const row = page.locator('[data-post-id]').first()
	await row
		.getByRole('button', { name: startsWith(m.postOptions(ANY)) })
		.click()
	await expect(
		page.getByRole('menuitem', { name: m.openOriginal }),
	).toHaveCount(0)
	await page.getByRole('menuitem', { name: m.copyLink }).click()
	await expect(toast).toHaveText(m.linkCopied)
	const copied = await clipboard()
	expect(copied).toMatch(/^https:\/\//)

	await page.evaluate(() => navigator.clipboard.writeText(''))
	await row.getByRole('link').first().click()
	const reader = page.locator('[data-reader]')
	const button = reader.getByRole('button', { name: m.copyLink })
	const options = reader.getByRole('button', {
		name: startsWith(m.postOptions(ANY)),
	})
	await expect(button.or(options)).toBeVisible()
	if (await button.isVisible()) await button.click()
	else {
		await options.click()
		await page.getByRole('menuitem', { name: m.copyLink }).click()
	}
	await expect.poll(clipboard).toBe(copied)
})

for (const supported of [true, false])
	test(`Share is ${supported ? 'offered with the title and link' : 'hidden'} when the device ${supported ? 'has' : 'lacks'} a share sheet`, async ({
		page,
	}) => {
		await page.addInitScript((has) => {
			const shared: ShareData[] = []
			Object.assign(window, { shared })
			const define = (name: string, value: unknown) =>
				Object.defineProperty(navigator, name, { value, configurable: true })
			define('canShare', has ? () => true : undefined)
			define(
				'share',
				has ? async (data: ShareData) => void shared.push(data) : undefined,
			)
		}, supported)
		await readerFixture(page)
		await page.goto(sourceUrl)
		await page
			.locator('[data-post-id]')
			.first()
			.getByRole('button', { name: startsWith(m.postOptions(ANY)) })
			.click()
		await expect(page.getByRole('menuitem', { name: m.copyLink })).toBeVisible()
		const share = page.getByRole('menuitem', { name: m.share, exact: true })
		if (!supported) return expect(share).toHaveCount(0)
		await share.click()
		const shared = await page.evaluate(
			() => (window as unknown as { shared: ShareData[] }).shared,
		)
		expect(shared).toEqual([
			{ title: expect.any(String), url: expect.stringMatching(/^https:/) },
		])
	})

import { test, expect } from './test'
import { readerFixture } from './fixtures'
import { m, startsWith, whole } from '../copy'

/** How long Posts take, and Later's Length and Progress filters. */

test(
	'rows and the open Post say how long they take, and Later filters by it',
	{ tag: '@visual' },
	async ({ page }, info) => {
		const { server } = await readerFixture(page)
		const post = (id: string) =>
			server.posts.find(({ postId }) => postId === id)!
		// An article, a video, and an episode someone started.
		post('progress').lengthSeconds = 8 * 60
		post('bridges').lengthSeconds = 80 * 60
		post('material').lengthSeconds = 40 * 60
		post('material').playback = { position: 600, duration: 2400 }
		post('room').laterAt = '2026-11-15T08:30:00Z'

		await page.goto('/?source=later')
		const row = (id: string) => page.locator(`li[data-post-id="${id}"]`)
		const length = (id: string) => row(id).locator('[data-length]')
		await expect(length('progress')).toHaveText(whole(m.length(0, 8)))
		await expect(length('bridges')).toHaveText(whole(m.length(1, 20)))
		await expect(length('material')).toHaveCount(0)
		await expect(row('material').locator('[data-time-left]')).toHaveText(
			whole(m.minutesLeft(30)),
		)
		await expect(length('room')).toHaveCount(0)

		const all = await page.locator('li[data-post-id]').count()
		const filters = page.getByRole('button', { name: m.filterPosts })
		await filters.click()
		const byLength = page.getByRole('combobox', {
			name: startsWith(m.lengthFilter),
		})
		const byProgress = page.getByRole('combobox', {
			name: startsWith(m.progressFilter),
		})
		await page.screenshot({ path: info.outputPath('filters.png') })
		await byLength.selectOption('long')
		await expect(page.locator('li[data-post-id]')).toHaveCount(1)
		await expect(row('bridges')).toBeVisible()
		await byLength.selectOption('')
		await byProgress.selectOption('in-progress')
		await expect(page.locator('li[data-post-id]')).toHaveCount(1)
		await expect(row('material')).toBeVisible()

		// Kept like the other filters, until cleared.
		await page.reload()
		await expect(page.locator('li[data-post-id]')).toHaveCount(1)
		await filters.click()
		await page.getByRole('button', { name: m.clearFilters }).click()
		await expect(page.locator('li[data-post-id]')).toHaveCount(all)
		await page.keyboard.press('Escape')
		await page.screenshot({ path: info.outputPath('later.png') })

		await page.goto('/?source=later&post=bridges')
		await expect(page.locator('[data-reader] [data-length]')).toHaveText(
			whole(m.length(1, 20)),
		)
		await page.screenshot({ path: info.outputPath('opened.png') })
	},
)

test('Favorites has no Length or Progress filter', async ({ page }) => {
	await readerFixture(page)
	await page.goto('/?source=favorite')
	await page.getByRole('button', { name: m.filterPosts }).click()
	await expect(page.getByRole('combobox')).toHaveCount(2)
})

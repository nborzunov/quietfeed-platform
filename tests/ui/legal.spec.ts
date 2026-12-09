import { expect, test } from '@playwright/test'
import { readerFixture } from './fixtures.ts'

test('sign-in and Settings link the public legal drafts @visual', async ({
	page,
}) => {
	await readerFixture(page, { signedOut: true })
	await page.goto('/sign-in')
	await page.getByRole('link', { name: 'Privacy policy' }).click()
	await expect(
		page.getByRole('heading', { name: 'Privacy policy', level: 1 }),
	).toBeVisible()
	await expect(page.getByText('Draft for owner review')).toBeVisible()
	await expect(page.getByText(/TODO: Add the data controller/)).toBeVisible()
	await page.screenshot({
		path: test.info().outputPath('privacy.png'),
		fullPage: true,
	})

	await page.goto('/settings')
	await expect(
		page.getByRole('link', { name: 'Privacy policy' }),
	).toHaveAttribute('href', '/privacy')
	await page.getByRole('link', { name: 'Terms of service' }).click()
	await expect(
		page.getByRole('heading', { name: 'Terms of service', level: 1 }),
	).toBeVisible()
	await expect(page.getByText(/TODO: Choose the governing law/)).toBeVisible()
	await page.screenshot({
		path: test.info().outputPath('terms.png'),
		fullPage: true,
	})
})

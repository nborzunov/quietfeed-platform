import { expect, test } from '@playwright/test'
import { readerFixture } from './fixtures.ts'
import { m } from '../copy'

test('sign-in and Settings link the public legal drafts @visual', async ({
	page,
}) => {
	await readerFixture(page, { signedOut: true })
	await page.goto('/sign-in')
	await page.getByRole('link', { name: m.legal.privacy.title }).click()
	await expect(
		page.getByRole('heading', { name: m.legal.privacy.title, level: 1 }),
	).toBeVisible()
	await expect(page.getByText(m.legal.draft)).toBeVisible()
	await expect(
		page.getByText(m.legal.privacy.sections[0].paragraphs[0]),
	).toBeVisible()
	await page.screenshot({
		path: test.info().outputPath('privacy.png'),
		fullPage: true,
	})

	await page.goto('/settings')
	await expect(
		page.getByRole('link', { name: m.legal.privacy.title }),
	).toHaveAttribute('href', '/privacy')
	await page.getByRole('link', { name: m.legal.terms.title }).click()
	await expect(
		page.getByRole('heading', { name: m.legal.terms.title, level: 1 }),
	).toBeVisible()
	await expect(
		page.getByText(m.legal.terms.sections[3].paragraphs[0]),
	).toBeVisible()
	await page.screenshot({
		path: test.info().outputPath('terms.png'),
		fullPage: true,
	})
})

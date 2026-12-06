import type { Page } from '@playwright/test'

/**
 * Pastes `text` into the focused field through the real clipboard, as a
 * person does. `fill()` sets the value directly and skips what a paste goes
 * through (`maxlength`, input filters), so paste tests use this instead
 * (DESIGN.md → Forms: pasting works like typing).
 */
export async function paste(page: Page, text: string) {
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
	await page.evaluate((value) => navigator.clipboard.writeText(value), text)
	await page.keyboard.press('ControlOrMeta+V')
}

import type { Page } from '@playwright/test'

/**
 * Everything the open dialog shows (its text and field values) on each frame,
 * from now until it leaves the page, without repeats. Start it before the
 * click that closes the dialog: a dialog that keeps its content while it
 * animates out (DESIGN.md → Dialogs) yields one entry.
 */
export function watchDialogClosing(page: Page): Promise<string[]> {
	return page.evaluate(
		() =>
			new Promise<string[]>((resolve) => {
				const seen: string[] = []
				const frame = () => {
					const dialog = document.querySelector('[role="dialog"]')
					if (!dialog) return resolve(seen)
					const fields = [...dialog.querySelectorAll('input')].map(
						(field) => field.value,
					)
					const shown = [dialog.textContent ?? '', ...fields].join(' | ')
					if (seen.at(-1) !== shown) seen.push(shown)
					requestAnimationFrame(frame)
				}
				frame()
			}),
	)
}

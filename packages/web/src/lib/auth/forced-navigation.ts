let forced = 0

/**
 * A navigation the app has to make, not one the reader chose (the session
 * ended, the account was deleted). Unsaved-change guards let it through:
 * there is nothing left to save the drafts to.
 */
export async function navigateForced(go: () => Promise<void>): Promise<void> {
	forced++
	try {
		await go()
	} finally {
		forced--
	}
}

export function isForcedNavigation(): boolean {
	return forced > 0
}

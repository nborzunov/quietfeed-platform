export const COUNT_CEILING = 99

/** Compact badge text: exact up to 99, then `99+`. */
export function formatCount(count: number): string {
	return count > COUNT_CEILING ? `${COUNT_CEILING}+` : String(count)
}

/** True when the badge text hides the exact number. */
export function isCapped(count: number): boolean {
	return count > COUNT_CEILING
}

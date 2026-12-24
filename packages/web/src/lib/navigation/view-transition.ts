import type { onNavigate } from '$app/navigation'
import { tick } from 'svelte'

/**
 * Shows a navigation as a view transition: `before` changes the old page's
 * last state as the new page appears. Without support, or with reduced
 * motion, it switches at once.
 */
export function glide(
	navigation: Parameters<Parameters<typeof onNavigate>[0]>[0],
	before: () => void,
): Promise<void> | void {
	const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
	if (still || !document.startViewTransition) return before()
	return new Promise((resolve) => {
		document.startViewTransition(async () => {
			before()
			resolve()
			await navigation.complete
			await tick()
		})
	})
}

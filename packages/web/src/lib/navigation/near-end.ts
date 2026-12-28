import type { Attachment } from 'svelte/attachments'

/**
 * Runs `action` when the end of a scrolled list comes near: the next page, or
 * older Posts sooner. It observes again whenever a `watched` value changes, so
 * a sentinel that stays in view still asks.
 */
export const nearEnd =
	(action: () => void, ..._watched: unknown[]): Attachment<HTMLElement> =>
	(node) => {
		const root = node.closest('[data-scroll-viewport]')
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) action()
			},
			{ root, rootMargin: '0px 0px 600px 0px' },
		)
		observer.observe(node)
		return () => observer.disconnect()
	}

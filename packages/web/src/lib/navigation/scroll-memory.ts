/**
 * Scroll positions that come back with Back and Forward (DESIGN.md → Scroll
 * position). SvelteKit restores the window's scroll, but the reader scrolls
 * inside its own panes, so a page lists them here and exports the result as
 * its `snapshot`: each history entry then keeps where every pane was.
 *
 * Positions are recorded as the person scrolls and frozen when a navigation
 * starts (`freeze`), because by the time SvelteKit asks for them the page may
 * already show its next list. Content may still be loading when a page comes
 * back, so restoring retries each frame until the pane is tall enough, for up
 * to `RESTORE_MS`, and stops as soon as the person scrolls, types or clicks.
 */
export const RESTORE_MS = 2000

export type ScrollPositions = Record<string, number>

export function scrollMemory(panes: Record<string, string>) {
	let recorded: ScrollPositions = {}
	let frozen = false

	function read(): ScrollPositions {
		const positions: ScrollPositions = {}
		for (const [name, selector] of Object.entries(panes)) {
			const pane = document.querySelector(selector)
			// A hidden pane reads 0: it keeps what was recorded instead.
			if (pane instanceof HTMLElement && pane.offsetParent !== null)
				positions[name] = pane.scrollTop
		}
		return positions
	}

	function onScroll(event: Event) {
		if (frozen || !(event.target instanceof Element)) return
		for (const [name, selector] of Object.entries(panes))
			if (event.target.matches(selector))
				recorded[name] = event.target.scrollTop
	}

	return {
		/** Records the panes' scroll until the returned function is called. */
		track(): () => void {
			document.addEventListener('scroll', onScroll, {
				capture: true,
				passive: true,
			})
			return () =>
				document.removeEventListener('scroll', onScroll, { capture: true })
		},
		/** A navigation starts: keep the positions as they were (`beforeNavigate`). */
		freeze() {
			if (!frozen) recorded = { ...recorded, ...read() }
			frozen = true
		},
		/** A navigation ended: record the new page's panes (`afterNavigate`). */
		resume() {
			frozen = false
			recorded = read()
		},
		capture(): ScrollPositions {
			return frozen ? { ...recorded } : { ...recorded, ...read() }
		},
		restore(positions: ScrollPositions) {
			const pending = new Map(
				Object.entries(positions).flatMap(([name, top]) =>
					panes[name] && top > 0 ? [[name, top] as const] : [],
				),
			)
			if (pending.size === 0) return
			const deadline = performance.now() + RESTORE_MS
			const events = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const
			const stop = () => {
				pending.clear()
				for (const type of events)
					window.removeEventListener(type, stop, { capture: true })
			}
			for (const type of events)
				window.addEventListener(type, stop, { capture: true, passive: true })
			const step = () => {
				for (const [name, top] of pending) {
					const pane = document.querySelector(panes[name])
					if (!(pane instanceof HTMLElement)) continue
					pane.scrollTop = top
					recorded[name] = pane.scrollTop
					if (Math.abs(pane.scrollTop - top) <= 1) pending.delete(name)
				}
				if (pending.size > 0 && performance.now() < deadline)
					requestAnimationFrame(step)
				else stop()
			}
			step()
		},
	}
}

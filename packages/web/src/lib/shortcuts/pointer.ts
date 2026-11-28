import { readable } from 'svelte/store'

/** Devices with a mouse or trackpad: the only ones that show key hints and Settings → Shortcuts. */
export const FINE_POINTER_QUERY = '(hover: hover) and (pointer: fine)'

function query(): MediaQueryList | null {
	if (typeof window === 'undefined' || !window.matchMedia) return null
	return window.matchMedia(FINE_POINTER_QUERY)
}

/** True while the device has a fine pointer that hovers (follows changes, such as a docked tablet). */
export const finePointer = readable(query()?.matches ?? false, (set) => {
	const list = query()
	if (!list) return
	set(list.matches)
	const onChange = () => set(list.matches)
	list.addEventListener('change', onChange)
	return () => list.removeEventListener('change', onChange)
})

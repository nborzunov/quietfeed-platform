/**
 * The last value an overlay showed while open. A modal stays on screen for its
 * close animation after the state behind it is cleared, so it renders this
 * value instead of an empty or changed body (DESIGN.md → Dialogs keep their
 * content while closing).
 *
 * `keepWhileClosing(() => topics.deleting).current` is the Topic being
 * deleted while the confirm is open, and still that Topic while it closes.
 */
export function keepWhileClosing<T>(read: () => T | null | undefined): {
	readonly current: T | null
} {
	let last: T | null = null
	const current = $derived.by(() => {
		const value = read()
		if (value !== null && value !== undefined) last = value
		return last
	})
	return {
		get current() {
			return current
		},
	}
}

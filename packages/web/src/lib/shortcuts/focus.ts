/** Focuses the search field the reader can see, preferring the Post list's (the `/` shortcut). */
export function focusVisibleSearch(): void {
	const fields = [
		...document.querySelectorAll<HTMLInputElement>('input[data-search]'),
	].filter((field) => field.getClientRects().length > 0)
	const field =
		fields.find((candidate) => candidate.dataset.search === 'posts') ??
		fields[0]
	field?.focus()
	field?.select()
}

/** Focuses the search page's field, with its words selected; false when no page shows one. */
export function focusGlobalSearch(): boolean {
	const field = document.querySelector<HTMLInputElement>(
		'input[data-global-search]',
	)
	if (!field || field.getClientRects().length === 0) return false
	field.focus()
	field.select()
	return true
}

/** Focuses the open Post, so its keys and scrolling work at once. */
export function focusOpenPost(): void {
	document
		.querySelector<HTMLElement>('[data-reader]')
		?.focus({ preventScroll: true })
}

/** Controls that Space presses or toggles itself. */
const SPACE_CONTROLS =
	'a[href], button, input, select, textarea, summary, iframe, [contenteditable], [role="button"], [role="link"], [role="checkbox"], [role="switch"], [role="tab"], [role="radio"], [role="option"], [role="menuitem"]'

/** Controls whose arrow keys already move something (tabs, menus, sliders, fields). */
const ARROW_CONTROLS =
	'input, select, textarea, [contenteditable], [role="tab"], [role="tablist"], [role="radio"], [role="radiogroup"], [role="slider"], [role="option"], [role="listbox"], [role="combobox"], [role="menu"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="tree"], [role="treeitem"], [role="grid"]'

/**
 * The reader has focus (the `Space` player key): focus is in the open Post
 * but not on a control Space presses, or nothing has focus while a Post is open.
 */
export function readerHasFocus(): boolean {
	const active = document.activeElement
	if (!active || active === document.body)
		return document.querySelector('[data-reader]') !== null
	return (
		active.closest('[data-reader]') !== null && !active.matches(SPACE_CONTROLS)
	)
}

/** The arrow keys move nothing where focus is, so they can seek the player. */
export function arrowsFree(): boolean {
	const active = document.activeElement
	return !active || active.closest(ARROW_CONTROLS) === null
}

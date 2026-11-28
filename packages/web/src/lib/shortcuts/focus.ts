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

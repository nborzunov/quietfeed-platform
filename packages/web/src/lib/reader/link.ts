const CLOSING: Record<string, string> = { ')': '(', ']': '[', '}': '{' }
const count = (text: string, character: string) =>
	text.split(character).length - 1

/**
 * The link in what the reader pasted or typed, without what a copy often brings
 * along: words around it, a dot or comma at the end, brackets, quotes. A bracket
 * that belongs to the link (`…/Mercury_(planet)`) stays, and so does a space in
 * text that is a link from its start (`…?q=climate change`).
 */
export function cleanLink(text: string): string {
	const trimmed = text.trim()
	let link = /^https?:\/\//i.test(trimmed)
		? trimmed
		: /https?:\/\/[^\s<>"“”«»]+/i.exec(trimmed)?.[0]
	if (!link) return trimmed
	for (;;) {
		const last = link.at(-1)!
		const opening = CLOSING[last]
		const stray = opening
			? count(link, last) > count(link, opening)
			: /[.,;:!?'’…]/.test(last)
		if (!stray) return link
		link = link.slice(0, -1)
	}
}

/** Whether a link is whole enough to check without being asked. */
export function looksLikeLink(link: string): boolean {
	if (!/^https?:\/\//i.test(link)) return false
	try {
		return /\.[^.]{2,}$/.test(new URL(link).hostname)
	} catch {
		return false
	}
}

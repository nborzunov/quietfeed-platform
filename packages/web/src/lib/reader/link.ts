const CLOSING: Record<string, string> = { ')': '(', ']': '[', '}': '{' }
const count = (text: string, character: string) =>
	text.split(character).length - 1

const isLink = (text: string) => /^https?:\/\//i.test(text)

/** Takes off what a copy leaves at a link's end: a dot or comma, a quote, an unmatched bracket. */
function trimEnd(link: string): string {
	for (;;) {
		const last = link.at(-1) ?? ''
		const opening = CLOSING[last]
		const stray = opening
			? count(link, last) > count(link, opening)
			: /[.,;:!?'’…"“”«»<>\s]/.test(last)
		if (!stray) return link
		link = link.slice(0, -1)
	}
}

/**
 * The links that pasted or typed text can mean, likeliest first:
 * 1. without what a copy brings along: words before it, a dot, quote or bracket
 *    at the end. A bracket that belongs to the link (`…/Mercury_(planet)`) stays;
 * 2. as written, for a link that really ends that way (`…/tags/yahoo!`);
 * 3. up to its first space, when words follow it.
 */
export function linkCandidates(text: string): string[] {
	const trimmed = text.trim()
	const written = isLink(trimmed)
		? trimmed
		: /https?:\/\/[^\s<>"“”«»]+/i.exec(trimmed)?.[0]
	if (!written) return [trimmed]
	const first = written.split(/\s/)[0]
	return [...new Set([trimEnd(written), written, trimEnd(first)])]
}

export const cleanLink = (text: string): string => linkCandidates(text)[0]

/** Whether a link is whole enough to check without being asked. */
export function looksLikeLink(link: string): boolean {
	if (!/^https?:\/\//i.test(link)) return false
	try {
		return /\.[^.]{2,}$/.test(new URL(link).hostname)
	} catch {
		return false
	}
}

import {
	parseSearchQuery,
	type SearchTerms,
} from '../../packages/api/src/domain/search/searchQuery.ts'
import type {
	SearchPiece,
	SearchRequest,
} from '../../packages/web/src/lib/api.ts'

/*
 * Global search for the stand-in: the API's rules on whole words, without
 * Elasticsearch. It doesn't know word forms ("run" finds "running") or ranking
 * beyond "titles first, then newest", so a spec that needs those belongs in
 * the API's own search tests. The scenarios in
 * `packages/api/src/test/webBehaviour/searchScenarios.ts` compare the rest.
 */

type SearchedPost = {
	postId: string
	title: string
	content: string
	contentSnippet: string
	publishedAt?: string
}

type Term = { tokens: string[]; begins?: boolean; phrase?: boolean }

const EXCERPT_LENGTH = 180
const TOKEN = /[\p{L}\p{N}]+/gu

const tokensOf = (text: string) => text.toLowerCase().match(TOKEN) ?? []

function textOf({ content, contentSnippet }: SearchedPost): string {
	const plain = (html: string) =>
		html
			.replace(/<[^>]*>/g, ' ')
			.replace(/\s+/g, ' ')
			.trim()
	return plain(content) || plain(contentSnippet)
}

/** One letter wrong, missing, added or swapped, after the first; short words must be exact. */
function isSimilar(a: string, b: string): boolean {
	if (a === b) return true
	if (a[0] !== b[0] || a.length < 4 || Math.abs(a.length - b.length) > 1)
		return false
	let start = 0
	while (start < a.length && a[start] === b[start]) start++
	const rest = (text: string, from: number) => text.slice(start + from)
	return (
		rest(a, 1) === rest(b, 1) ||
		rest(a, 1) === rest(b, 0) ||
		rest(a, 0) === rest(b, 1) ||
		(a[start] === b[start + 1] &&
			a[start + 1] === b[start] &&
			rest(a, 2) === rest(b, 2))
	)
}

function termsOf(terms: SearchTerms): { wanted: Term[]; excluded: Term[] } {
	const word = (text: string): Term => ({ tokens: tokensOf(text) })
	const phrase = (text: string): Term => ({ ...word(text), phrase: true })
	return {
		wanted: [
			...terms.words.map(word),
			...(terms.beginning ? [{ ...word(terms.beginning), begins: true }] : []),
			...terms.phrases.map(phrase),
		],
		excluded: [
			...terms.excluded.words.map(word),
			...terms.excluded.phrases.map(phrase),
		],
	}
}

/** Whether a word of the text is the term's word at `at`. */
function isHit(term: Term, at: number, token: string, similar: boolean) {
	const asked = term.tokens[at]!
	return (
		token === asked ||
		(!!term.begins &&
			at === term.tokens.length - 1 &&
			token.startsWith(asked)) ||
		(similar && !term.phrase && isSimilar(asked, token))
	)
}

function matches(term: Term, text: string, similar: boolean): boolean {
	const tokens = tokensOf(text)
	if (term.phrase)
		return tokens.some((_, from) =>
			term.tokens.every((asked, at) => tokens[from + at] === asked),
		)
	return term.tokens.every((_, at) =>
		tokens.some((token) => isHit(term, at, token, similar)),
	)
}

/** The text as the API's pieces: matched words, and matched phrases whole, are hits. */
function marked(text: string, terms: Term[], similar: boolean): SearchPiece[] {
	const found = terms.filter((term) => matches(term, text, similar))
	const words = [...text.matchAll(TOKEN)].map(({ 0: word, index }) => ({
		token: word.toLowerCase(),
		start: index,
		end: index + word.length,
	}))
	const pieces: SearchPiece[] = []
	let at = 0
	for (const [position, { token, start }] of words.entries()) {
		if (start < at) continue
		/** Words marked together from here. */
		const run = Math.max(
			...found.map(({ tokens, ...term }) => {
				if (!term.phrase)
					return tokens.some((_, asked) =>
						isHit({ tokens, ...term }, asked, token, similar),
					)
						? 1
						: 0
				const fits = tokens.every(
					(asked, next) => words[position + next]?.token === asked,
				)
				return fits ? tokens.length : 0
			}),
			0,
		)
		if (run === 0) continue
		const { end } = words[position + run - 1]!
		if (start > at) pieces.push({ text: text.slice(at, start), hit: false })
		pieces.push({ text: text.slice(start, end), hit: true })
		at = end
	}
	if (at < text.length) pieces.push({ text: text.slice(at), hit: false })
	return pieces
}

/** The sentences from the first match on, or the beginning; at most about 180 characters. */
function excerpt(text: string, terms: Term[], similar: boolean): SearchPiece[] {
	if (text.length > EXCERPT_LENGTH) {
		const pieces = marked(text, terms, similar)
		const before = pieces.findIndex(({ hit }) => hit)
		const hitAt = pieces
			.slice(0, Math.max(before, 0))
			.reduce((length, piece) => length + piece.text.length, 0)
		const from = text.lastIndexOf('. ', hitAt)
		const start = from === -1 ? 0 : from + 2
		const end = text.lastIndexOf(' ', start + EXCERPT_LENGTH)
		text = text.slice(start, end > start ? end : start + EXCERPT_LENGTH)
	}
	return marked(text, terms, similar)
}

export class InvalidSearchCursor extends Error {}

/** One page of the search over the Posts the reader may see; the caller filters those. */
export function searchPage<P extends SearchedPost>(
	posts: P[],
	search: SearchRequest,
	{ inText, pageSize }: { inText: boolean; pageSize: number },
) {
	const parsed = parseSearchQuery(search.q)
	if (!parsed)
		return { found: [], nextCursor: null, count: 0, approximate: false }
	const { wanted, excluded } = termsOf(parsed)
	const inEither = (term: Term, post: P, similar: boolean) =>
		matches(term, post.title, similar) ||
		(inText && matches(term, textOf(post), similar))
	const find = (similar: boolean) =>
		posts.filter(
			(post) =>
				wanted.every((term) => inEither(term, post, similar)) &&
				!excluded.some((term) => inEither(term, post, false)),
		)

	// What a cursor belongs to: the first page of the usual search is plain "50".
	const kind = [search.order ?? 'best', inText ? 'text' : 'titles'].join(' ')
	const [offset, cursorKind = 'best text', similarly] = (
		search.cursor ?? `0|${kind}`
	).split('|')
	if (cursorKind !== kind) throw new InvalidSearchCursor()
	let approximate = similarly !== undefined
	let found = find(approximate)
	if (!search.cursor && found.length === 0) {
		found = find(true)
		approximate = found.length > 0
	}

	const time = (post: P) => Date.parse(post.publishedAt ?? '') || 0
	const newest = (a: P, b: P) =>
		time(b) - time(a) || (a.postId < b.postId ? 1 : -1)
	const inTitle = (post: P) =>
		wanted.filter((term) => matches(term, post.title, approximate)).length
	found.sort(
		search.order === 'newest'
			? newest
			: search.order === 'oldest'
				? (a, b) => newest(b, a)
				: (a, b) => inTitle(b) - inTitle(a) || newest(a, b),
	)
	const start = Number(offset)
	const end = start + Math.min(search.limit ?? pageSize, pageSize)
	const next = [
		String(end),
		...(kind !== 'best text' || approximate ? [kind] : []),
		...(approximate ? ['similar'] : []),
	].join('|')
	return {
		found: found.slice(start, end).map((post) => ({
			post,
			title: marked(post.title, wanted, approximate),
			excerpt: inText ? excerpt(textOf(post), wanted, approximate) : [],
		})),
		nextCursor: end < found.length ? next : null,
		count: found.length,
		approximate,
	}
}

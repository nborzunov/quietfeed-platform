import type {
	OpenedPost,
	SearchPiece,
	SearchRequest,
} from '../../packages/web/src/lib/api.ts'

/**
 * Global search over the fixture Posts, much simpler than the API's: every word
 * must be somewhere in the title or the text. When none is, a title that shares
 * a word's first three letters counts as similar.
 */
export function searchAnswer(
	posts: OpenedPost[],
	search: SearchRequest,
	searchText: boolean,
	pageSize: number,
) {
	const words = search.q.toLowerCase().split(/\s+/).filter(Boolean)
	const textOf = (post: OpenedPost) =>
		searchText ? post.content.replace(/<[^>]+>/g, ' ') : ''
	const has = (post: OpenedPost, word: string) =>
		`${post.title} ${textOf(post)}`.toLowerCase().includes(word)
	const visible = posts.filter(
		(post) =>
			(!search.kind || post.kind === search.kind) &&
			(!search.source || post.rssLink === search.source),
	)
	const exact = visible.filter((post) => words.every((word) => has(post, word)))
	const matches =
		exact.length > 0
			? exact
			: visible.filter((post) =>
					words.some((word) =>
						post.title?.toLowerCase().includes(word.slice(0, 3)),
					),
				)
	const inTitle = (post: OpenedPost) =>
		words.some((word) => post.title?.toLowerCase().includes(word))
	const newest = (a: OpenedPost, b: OpenedPost) =>
		Date.parse(b.pubDate) - Date.parse(a.pubDate)
	matches.sort(
		search.order === 'newest'
			? newest
			: search.order === 'oldest'
				? (a, b) => newest(b, a)
				: (a, b) => Number(inTitle(b)) - Number(inTitle(a)) || newest(a, b),
	)
	const start = Number(search.cursor ?? 0)
	const end = start + Math.min(search.limit ?? 50, pageSize)
	return {
		ok: true,
		results: matches
			.slice(start, end)
			.map(({ content: _content, ...post }) => ({
				post,
				title: marked(post.title ?? '', words),
				excerpt: searchText
					? marked(post.contentSnippet.slice(0, 180), words)
					: [],
			})),
		nextCursor: end < matches.length ? String(end) : null,
		count: matches.length,
		approximate: exact.length === 0 && matches.length > 0,
	}
}

/** Text as the API's pieces, with the searched words as hits. */
function marked(text: string, words: string[]): SearchPiece[] {
	if (words.length === 0) return [{ text, hit: false }]
	const pattern = words
		.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
		.join('|')
	return text
		.split(new RegExp(`(${pattern})`, 'i'))
		.map((piece, index) => ({ text: piece, hit: index % 2 === 1 }))
		.filter((piece) => piece.text !== '')
}

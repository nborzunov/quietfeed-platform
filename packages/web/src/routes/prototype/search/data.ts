// PROTOTYPE (#30), throwaway: sample Posts and a toy search. Not the real engine.
import type { SourceKind } from '#lib/api.ts'

export type ProtoPost = {
	postId: string
	title: string
	sourceTitle: string
	kind: SourceKind
	pubDate: string
	content: string
	contentSnippet: string
	link: string
	read: boolean
	favoriteAt?: string
	laterAt?: string
}

const day = (ago: number) =>
	new Date(Date.now() - ago * 86_400_000 - 3_600_000).toISOString()

const raw: [
	title: string,
	source: string,
	kind: SourceKind,
	ago: number,
	marks: string,
	content: string,
][] = [
	[
		'Solid-state batteries leave the lab',
		'Field Notes on Energy',
		'posts',
		2,
		'u',
		'After a decade of promises, two factories are finally shipping solid-state cells. The first batteries go into power tools, not cars, because a drill forgives a short cycle life. The chemistry replaces the liquid electrolyte with a ceramic sheet, which lets engineers pack more energy into the same volume. The open question is cost: every ceramic layer still has to be fired, inspected and stacked by slow machines.',
	],
	[
		'Why your phone dies in the cold',
		'Everyday Physics',
		'video',
		9,
		'r',
		'We put three phones in a freezer and measured what happened. Cold slows the ions inside a lithium battery, so its voltage sags and the phone thinks it is empty. Warm it in your pocket and most of the charge comes back. Chapters: 0:00 The freezer, 2:10 What voltage sag means, 6:45 How car makers preheat a pack.',
	],
	[
		'The grid after sunset',
		'Field Notes on Energy',
		'posts',
		21,
		'rf',
		'Solar covers the afternoon. The evening is harder. California now discharges more than ten gigawatts from battery storage at dusk, enough to push gas plants off the margin for three hours. Operators describe a new daily rhythm: charge at noon, wait, then run everything at seven.',
	],
	[
		'Episode 112: Repairing an electric car',
		'The Workshop Hour',
		'podcast',
		34,
		'rl',
		'Mara explains how independent garages learned to repair electric cars without the maker’s help. We talk about reading a battery pack’s health, replacing one bad module instead of the whole pack, and the insurance rules that still write off good cars.',
	],
	[
		'Running a small server for ten years',
		'Quiet Computing',
		'posts',
		5,
		'u',
		'This site has been running on the same machine since 2016. I replaced the disk twice and the fan once. The lesson is boring: choose software that changes slowly, write down every step, and rehearse the restore before you need it.',
	],
	[
		'What I run at home now',
		'Quiet Computing',
		'posts',
		88,
		'r',
		'A list of the services I still run, and the ones I gave up. Mail went first. Photos stayed. The backup job runs at night and writes to a disk in another building.',
	],
	[
		'How marathon runners pace a race',
		'Everyday Physics',
		'video',
		47,
		'r',
		'An even pace beats a fast start almost every time. We follow a runner with a power meter for forty-two kilometres and compare her plan with what her legs did after kilometre thirty.',
	],
	[
		'Rust for people who write Python',
		'Quiet Computing',
		'posts',
		12,
		'uf',
		'Ownership sounds strange until you see the bug it prevents. This guide rewrites one small Python script in Rust, line by line, and explains each compiler error as it appears.',
	],
	[
		'Why trust is slow',
		'Letters from the Harbour',
		'posts',
		63,
		'r',
		'Trust arrives on foot and leaves on horseback. A harbour town learned that the hard way when its ferry company changed the timetable without asking anyone.',
	],
	[
		'JavaScript without a build step',
		'Quiet Computing',
		'posts',
		140,
		'r',
		'Browsers load modules on their own now. For a small site you can write JavaScript in plain files, skip the bundler, and still ship something quick.',
	],
	[
		'Episode 109: The last lighthouse keeper',
		'The Workshop Hour',
		'podcast',
		76,
		'r',
		'He kept the light for thirty-one years, and the generator for longer. We talk about storms, paint, and the battery bank that replaced him in 2011.',
	],
	[
		'A map of every harbour bell',
		'Letters from the Harbour',
		'posts',
		15,
		'ul',
		'Each bell on this coast was tuned to a different note so that a captain in fog could tell where he was. Someone has finally recorded all of them.',
	],
	[
		'Как устроены аккумуляторы',
		'Простая наука',
		'video',
		27,
		'r',
		'Разбираем аккумулятор телефона по слоям: анод, катод, электролит. Почему ёмкость падает зимой и что делать, чтобы батарея прожила дольше.',
	],
	[
		'Новости энергетики за неделю',
		'Простая наука',
		'video',
		6,
		'u',
		'Главная новость недели: первая станция хранения энергии на натриевых аккумуляторах. Также говорим о ветре, сетях и ценах.',
	],
	[
		'The bridge that sings',
		'Everyday Physics',
		'video',
		3,
		'u',
		'When the wind comes from the west, the new railing hums a clear A. We bring a microphone and an engineer to find out which slot is singing.',
	],
	[
		'Bread at altitude',
		'Letters from the Harbour',
		'posts',
		1,
		'u',
		'Dough rises faster in the mountains and then collapses. Less yeast, more patience and a hotter oven fix most of it.',
	],
	[
		'Recycling a battery, step by step',
		'Field Notes on Energy',
		'posts',
		110,
		'r',
		'First the pack is discharged, then shredded under nitrogen. What remains is called black mass, and it holds most of the nickel and cobalt. We visited a plant that recovers ninety-five percent of both.',
	],
	[
		'The case for boring batteries',
		'Field Notes on Energy',
		'posts',
		190,
		'rf',
		'Iron and sodium will never win a spec sheet. They are heavy, cheap and hard to set on fire, which is what you want from something that sits in a field for twenty years.',
	],
]

export const posts: ProtoPost[] = raw.map(
	([title, sourceTitle, kind, ago, marks, content], index) => ({
		postId: `p${index + 1}`,
		title,
		sourceTitle,
		kind,
		pubDate: day(ago),
		content,
		contentSnippet: content,
		link: 'https://example.com/',
		read: !marks.includes('u'),
		...(marks.includes('f') ? { favoriteAt: day(1) } : {}),
		...(marks.includes('l') ? { laterAt: day(1) } : {}),
	}),
)

export const sourceNames = [...new Set(posts.map((p) => p.sourceTitle))].sort()

const WORD = /[\p{L}\p{N}]+/gu
const words = (text: string) => text.toLocaleLowerCase().match(WORD) ?? []
const stem = (word: string) =>
	word.length < 4
		? word
		: word
				.replace(/ies$/, 'y')
				.replace(/(nn|mm|pp)ing$/, (s) => s[0])
				.replace(/(ing|ers|er|s)$/, '')
				.replace(/(nn)$/, 'n')
				.replace(/(ами|ов|ы|ы|и|а|ь|ей|е)$/u, '')

function near(a: string, b: string): boolean {
	if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1)
		return false
	let i = 0
	while (i < a.length && a[i] === b[i]) i += 1
	return (
		a.slice(i + 1) === b.slice(i + 1) ||
		a.slice(i) === b.slice(i + 1) ||
		a.slice(i + 1) === b.slice(i)
	)
}

type Term = { word: string; last: boolean }
type Query = { terms: Term[]; phrases: string[]; excluded: string[] }

function parse(input: string): Query {
	const phrases: string[] = []
	const rest = input.replace(/"([^"]+)"?/g, (_, phrase: string) => {
		phrases.push(phrase.toLocaleLowerCase().trim())
		return ' '
	})
	const excluded: string[] = []
	const kept = rest.replace(/(^|\s)-([\p{L}\p{N}]+)/gu, (_, gap, word) => {
		excluded.push(word.toLocaleLowerCase())
		return gap
	})
	const list = words(kept)
	return {
		terms: list.map((word, i) => ({
			word,
			last: i === list.length - 1 && !/\s$/.test(input),
		})),
		phrases,
		excluded,
	}
}

const hits = (term: Term, word: string, fuzzy: boolean) =>
	stem(word) === stem(term.word) ||
	(term.last && word.startsWith(term.word)) ||
	(fuzzy && (near(word, term.word) || near(stem(word), stem(term.word))))

export type Piece = { text: string; hit: boolean }
export type Result = {
	post: ProtoPost
	title: Piece[]
	excerpt: Piece[]
	score: number
}
export type Sort = 'best' | 'newest' | 'oldest'
export type SearchOutcome = { results: Result[]; approximate: boolean }

function pieces(text: string, query: Query, fuzzy: boolean): Piece[] {
	const marks: [number, number][] = []
	const lower = text.toLocaleLowerCase()
	for (const phrase of query.phrases) {
		const at = phrase ? lower.indexOf(phrase) : -1
		if (at >= 0) marks.push([at, at + phrase.length])
	}
	for (const match of lower.matchAll(WORD))
		if (query.terms.some((term) => hits(term, match[0], fuzzy)))
			marks.push([match.index, match.index + match[0].length])
	marks.sort((a, b) => a[0] - b[0])
	const out: Piece[] = []
	let at = 0
	for (const [from, to] of marks) {
		if (from < at) continue
		if (from > at) out.push({ text: text.slice(at, from), hit: false })
		out.push({ text: text.slice(from, to), hit: true })
		at = to
	}
	if (at < text.length) out.push({ text: text.slice(at), hit: false })
	return out
}

/** About two lines around the first match in the text. */
function excerptOf(text: string, query: Query, fuzzy: boolean): Piece[] {
	const first = pieces(text, query, fuzzy)
	const lead = first[0]
	if (!lead || lead.hit || first.length === 1) return first
	const from =
		lead.text.length > 60
			? lead.text.indexOf(' ', lead.text.length - 50) + 1
			: 0
	return [
		{ text: (from > 0 ? '… ' : '') + lead.text.slice(from), hit: false },
		...first.slice(1),
	]
}

export function search(
	input: string,
	options: { kind: string; source: string; sort: Sort },
): SearchOutcome {
	const query = parse(input)
	if (query.terms.length === 0 && query.phrases.length === 0)
		return { results: [], approximate: false }
	const run = (fuzzy: boolean): Result[] =>
		posts.flatMap((post) => {
			const inTitle = words(post.title)
			const inText = words(post.content)
			const all = [...inTitle, ...inText]
			const whole = `${post.title}\n${post.content}`.toLocaleLowerCase()
			if (query.excluded.some((x) => all.some((w) => stem(w) === stem(x))))
				return []
			if (!query.phrases.every((phrase) => whole.includes(phrase))) return []
			if (!query.terms.every((t) => all.some((w) => hits(t, w, fuzzy))))
				return []
			const count = (list: string[]) =>
				list.filter((w) => query.terms.some((t) => hits(t, w, fuzzy))).length
			return [
				{
					post,
					title: pieces(post.title, query, fuzzy),
					excerpt: excerptOf(post.content, query, fuzzy),
					score: count(inTitle) * 5 + count(inText),
				},
			]
		})
	let results = run(false)
	const approximate = results.length === 0
	if (approximate) results = run(true)
	results = results.filter(
		({ post }) =>
			(options.kind === 'all' || post.kind === options.kind) &&
			(!options.source || post.sourceTitle === options.source),
	)
	const time = (r: Result) => Date.parse(r.post.pubDate)
	results.sort((a, b) =>
		options.sort === 'newest'
			? time(b) - time(a)
			: options.sort === 'oldest'
				? time(a) - time(b)
				: b.score - a.score || time(b) - time(a),
	)
	return { results, approximate: approximate && results.length > 0 }
}

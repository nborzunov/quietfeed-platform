import type {
    Piece,
    SearchPage,
    SearchQuery,
    SearchVisibility,
} from "../../domain/search/postSearchIndex.js"
import { HIT_END, HIT_START } from "./postDocument.js"

/** Elasticsearch accepts 65,536 values in one list. */
const VALUES_PER_LIST = 10_000
const EXCERPT_LENGTH = 180
/**
 * Similar spellings tried in one search, over all its words and fields.
 * Elasticsearch refuses a search with too many clauses: how many depends on
 * its memory and processors, and is never below 1,024.
 */
const SIMILAR_SPELLINGS = 700
/** Per word and field, as Elasticsearch does by default. */
const MAX_SPELLINGS_PER_WORD = 50
/** Matches further into a text than this are found but not highlighted. */
const MAX_HIGHLIGHTED_LENGTH = 500_000

type Clause = Record<string, unknown>

const anyOf = (clauses: Clause[]): Clause => ({
    bool: { should: clauses, minimum_should_match: 1 },
})

function visibleTo({ rssLinks, postIds }: SearchVisibility): Clause {
    const lists = (field: string, values: string[]) => {
        const clauses: Clause[] = []
        for (let at = 0; at < values.length; at += VALUES_PER_LIST)
            clauses.push({
                terms: { [field]: values.slice(at, at + VALUES_PER_LIST) },
            })
        return clauses
    }
    return anyOf([...lists("rssLink", rssLinks), ...lists("id", postIds)])
}

/** The `_search` body: one clause per word, so words may match in the title and the text. */
export function postSearchRequest(
    { terms, order, titlesOnly, similar }: SearchQuery,
    visible: SearchVisibility,
    { limit, after }: SearchPage,
): Record<string, unknown> {
    const forms = titlesOnly ? ["title^3"] : ["title^3", "content"]
    const exact = titlesOnly
        ? ["title.exact^3"]
        : ["title.exact^3", "content.exact"]
    const match = (
        query: string,
        fields: string[],
        options: Record<string, unknown> = { operator: "and" },
    ): Clause => ({ multi_match: { query, fields, ...options } })
    const word = (text: string) => match(text, forms)
    const phrase = (text: string) => match(text, exact, { type: "phrase" })
    // "a-b-c" is one word to the reader and three to Elasticsearch.
    const wordCount = [...terms.words, terms.beginning ?? ""]
        .join(" ")
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean).length
    const spellings = Math.max(
        1,
        Math.min(
            MAX_SPELLINGS_PER_WORD,
            Math.floor(
                SIMILAR_SPELLINGS / (wordCount * (forms.length + exact.length)),
            ),
        ),
    )
    const similarTo = (text: string) =>
        [forms, exact].map((fields) =>
            match(text, fields, {
                operator: "and",
                fuzziness: "AUTO:4,8",
                prefix_length: 1,
                max_expansions: spellings,
            }),
        )
    const looked = (text: string, isBeginning = false) => {
        const ways = [
            word(text),
            ...(isBeginning
                ? [match(text, exact, { type: "bool_prefix", operator: "and" })]
                : []),
            ...(similar ? similarTo(text) : []),
        ]
        return ways.length === 1 ? ways[0]! : anyOf(ways)
    }
    const time = order === "oldest" ? "asc" : "desc"
    const asked = {
        must: [
            ...terms.words.map((text) => looked(text)),
            ...(terms.beginning ? [looked(terms.beginning, true)] : []),
            ...terms.phrases.map(phrase),
        ],
        must_not: [
            ...terms.excluded.words.map(word),
            ...terms.excluded.phrases.map(phrase),
        ],
    }
    return {
        size: limit,
        _source: false,
        track_total_hits: true,
        query: { bool: { filter: [visibleTo(visible)], ...asked } },
        sort: [
            ...(order === "best" ? [{ _score: "desc" }] : []),
            { sortAt: time },
            { id: time },
        ],
        ...(after ? { search_after: after } : {}),
        highlight: {
            type: "unified",
            // Else each hit goes through the whole list in `visible` again.
            highlight_query: { bool: asked },
            pre_tags: [HIT_START],
            post_tags: [HIT_END],
            max_analyzed_offset: MAX_HIGHLIGHTED_LENGTH,
            fields: {
                title: {
                    matched_fields: ["title", "title.exact"],
                    number_of_fragments: 0,
                },
                ...(titlesOnly
                    ? {}
                    : {
                          content: {
                              matched_fields: ["content", "content.exact"],
                              number_of_fragments: 1,
                              fragment_size: EXCERPT_LENGTH,
                              // A Post found by its title shows how its text begins.
                              no_match_size: EXCERPT_LENGTH,
                          },
                      }),
            },
        },
    }
}

/** Splits highlighted text at its markers, so no markup ever travels. */
export function pieces(highlighted: string): Piece[] {
    const result: Piece[] = []
    for (const [index, part] of highlighted.split(HIT_START).entries()) {
        const [hit, rest] =
            index === 0
                ? ["", part]
                : (part.split(HIT_END, 2) as [string, string?])
        if (hit) result.push({ text: hit, hit: true })
        if (rest) result.push({ text: rest, hit: false })
    }
    return result
}

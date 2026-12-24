export const MAX_POST_SEARCH_LENGTH = 200

/** What a reader asked for, read from the words they typed. */
export type SearchTerms = {
    /** Every one must match, in any of its forms. */
    words: string[]
    /** The word still being typed: matches as a word or as the beginning of one. */
    beginning?: string
    /** Exact runs of words. */
    phrases: string[]
    /** None of these may match. */
    excluded: { words: string[]; phrases: string[] }
}

const MIN_BEGINNING_LENGTH = 2

/** A phrase (its closing quote optional at the end), or a run without spaces. */
const TERM = /(-?)"([^"]*)(?:"|$)|(\S+)/gu

/** Something a search can match: a letter, a digit or an emoji. */
const MATCHABLE = /[\p{L}\p{N}\p{Extended_Pictographic}]/u

/**
 * Reads the search box: words, `"exact phrases"` and `-exclusions`. Everything
 * else is an ordinary character. Null when there is nothing to look for, which
 * includes a search that only excludes.
 */
export function parseSearchQuery(text: string): SearchTerms | null {
    const query = text.trimStart().slice(0, MAX_POST_SEARCH_LENGTH)
    const terms: SearchTerms = {
        words: [],
        phrases: [],
        excluded: { words: [], phrases: [] },
    }
    for (const match of query.matchAll(TERM)) {
        const [whole, minus, phrase, run] = match
        if (phrase !== undefined) {
            if (MATCHABLE.test(phrase))
                (minus ? terms.excluded : terms).phrases.push(phrase.trim())
            continue
        }
        if (!run || !MATCHABLE.test(run)) continue
        if (run.startsWith("-")) {
            terms.excluded.words.push(run.slice(1))
            continue
        }
        const isLast = match.index + whole.length === query.length
        if (isLast && [...run].length >= MIN_BEGINNING_LENGTH)
            terms.beginning = run
        else terms.words.push(run)
    }
    return terms.words.length > 0 ||
        terms.phrases.length > 0 ||
        terms.beginning !== undefined
        ? terms
        : null
}

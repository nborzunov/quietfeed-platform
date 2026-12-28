import type { SearchTerms } from "./searchQuery.js"

/** What one reader may find: every Post of these Sources, and these Posts of others. */
export type SearchVisibility = { rssLinks: string[]; postIds: string[] }

export const SEARCH_ORDERS = ["best", "newest", "oldest"] as const
/** Best match (titles above text), or by publication time. */
export type SearchOrder = (typeof SEARCH_ORDERS)[number]

export type SearchQuery = {
    terms: SearchTerms
    order: SearchOrder
    /** Look at titles only, as a reader can choose in Settings. */
    titlesOnly: boolean
    /** Also match words that are only similar, for when nothing matches exactly. */
    similar: boolean
}

/** Where a page ended: the last hit's sort values, meaningful to the index only. */
export type SearchPosition = (string | number)[]

export type SearchPage = { limit: number; after?: SearchPosition }

/** A run of a Post's plain text; `hit` when it matched the search. */
export type Piece = { text: string; hit: boolean }

export type SearchHit = {
    postId: string
    /** The whole title; undefined when nothing in it matched. */
    title?: Piece[]
    /** The best fragment of the text; empty when only titles were searched. */
    excerpt: Piece[]
}

export type SearchHits = {
    hits: SearchHit[]
    /** Every match, not only this page's. */
    total: number
    /** Null on the last page. */
    next: SearchPosition | null
}

/** Finds Posts by their words. It never decides what a reader may see: `visible` does. */
export interface PostSearchIndex {
    /** Throws `SearchUnavailable`, also when `signal` ends the search. */
    search(
        query: SearchQuery,
        visible: SearchVisibility,
        page: SearchPage,
        signal?: AbortSignal,
    ): Promise<SearchHits>
}

/** The index can't be reached or can't answer now; everything else still works. */
export class SearchUnavailable extends Error {
    constructor(reason: string) {
        super(`Search is unavailable: ${reason}`)
        this.name = "SearchUnavailable"
    }
}

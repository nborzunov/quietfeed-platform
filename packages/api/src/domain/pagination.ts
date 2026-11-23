/** Keyset pagination: `cursor` is opaque and comes from a previous page's `nextCursor`. */
export type PageRequest = {
    cursor?: string
    limit: number
}

export type Page<T> = {
    items: T[]
    /** Null on the last page. */
    nextCursor: string | null
}

export const DEFAULT_PAGE_SIZE = 20
export const MAX_PAGE_SIZE = 100

export class InvalidPageCursor extends Error {
    constructor() {
        super("This page link is no longer valid")
    }
}

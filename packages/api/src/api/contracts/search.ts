import { z } from "zod"
import { failure, sourceKind } from "./common.js"
import { postSummary } from "./posts.js"

/** Best match (titles above text), or by publication time. */
export const searchOrder = z.enum(["best", "newest", "oldest"])

/** A run of plain text; `hit` when it matched. Joined, the runs are the whole text. */
export const searchPiece = z.object({ text: z.string(), hit: z.boolean() })

export const searchResult = z.object({
    post: postSummary,
    title: z.array(searchPiece),
    /** Empty when the reader searches titles only, or the Post has no text. */
    excerpt: z.array(searchPiece),
})

export type SearchOrderName = z.infer<typeof searchOrder>
export type SearchPiece = z.infer<typeof searchPiece>
export type SearchResultView = z.infer<typeof searchResult>

export const SEARCH_PAGE_SIZE = 50

/**
 * Global search: the signed-in reader's Posts (active Subscriptions, Favorites
 * and Later) by title and text. A POST, so the words stay out of request logs.
 * Pass `nextCursor` back as `cursor` with the same search; a cursor of another
 * order, or from before the reader changed their text setting, answers 400
 * `invalid-cursor`. The index may change between pages, so a client drops ids
 * it already has. An unknown or unfollowed `source` finds nothing.
 */
export const searchPostsContract = {
    method: "POST",
    url: "/search/posts",
    schema: {
        body: z.object({
            /** Words, `"exact phrases"` and `-exclusions`; 200 characters count. */
            q: z.string().max(500),
            kind: sourceKind.optional(),
            /** One Source's `rssLink`. */
            source: z.string().min(1).optional(),
            order: searchOrder.default("best"),
            limit: z
                .number()
                .int()
                .min(1)
                .max(SEARCH_PAGE_SIZE)
                .default(SEARCH_PAGE_SIZE),
            cursor: z.string().min(1).optional(),
        }),
        response: {
            200: z.object({
                ok: z.literal(true),
                results: z.array(searchResult),
                nextCursor: z.string().nullable(),
                /** Every match, not only this page's. */
                count: z.number().int().nonnegative(),
                /** Nothing matched exactly; the results are only similar. */
                approximate: z.boolean(),
            }),
            400: failure,
            401: failure,
            429: failure,
            503: failure,
        },
    },
} as const

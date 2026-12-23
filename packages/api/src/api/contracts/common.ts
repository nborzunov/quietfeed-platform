import { z } from "zod"
import { ERROR_CODES } from "../errorCodes.js"

/*
 * Shared pieces of the HTTP contracts. Contract modules import only zod and the code list so the web
 * package can type-check its client types against them.
 *
 * Routes spread a contract into Fastify, for example
 * `app.route({ ...listNotificationsContract, handler })`.
 * Unless a contract says otherwise, routes authenticate with the `session` cookie,
 * answer 401 with `failure` when it is missing, and send `cache-control: no-store`.
 */

/** Error body: a stable code. The client maps it to its own words; the API sends no text. */
export const failure = z.object({
    error: z.enum(ERROR_CODES),
})

export type Failure = z.infer<typeof failure>

type ContractShape = {
    schema: {
        body?: z.ZodType
        querystring?: z.ZodType
        params?: z.ZodType
        response: { 200: z.ZodType }
    }
}

/** The 200 body a contract's route sends. */
export type ContractResponse<C extends ContractShape> = z.output<
    C["schema"]["response"][200]
>

/** The JSON body a client sends to a contract's route. */
export type ContractBody<C extends ContractShape> =
    C["schema"]["body"] extends z.ZodType ? z.input<C["schema"]["body"]> : never

/** The query a client sends to a contract's route. */
export type ContractQuery<C extends ContractShape> =
    C["schema"]["querystring"] extends z.ZodType
        ? z.input<C["schema"]["querystring"]>
        : never

export const isoDateTime = z.iso.datetime({ offset: true })

export const sourceKind = z.enum(["video", "podcast", "posts"])

/** The Source fields feed items need to render a header or row. */
export const sourceRef = z.object({
    rssLink: z.string(),
    feedTitle: z.string().optional(),
    kind: sourceKind.optional(),
    imageUrl: z.string().optional(),
})

export type SourceRef = z.infer<typeof sourceRef>

export const DEFAULT_PAGE_LIMIT = 20
export const MAX_PAGE_LIMIT = 100

/** Keyset pagination query: pass the previous page's `nextCursor` as `cursor`. */
export const pageQuery = z.object({
    cursor: z.string().min(1).optional(),
    limit: z.coerce
        .number()
        .int()
        .min(1)
        .max(MAX_PAGE_LIMIT)
        .default(DEFAULT_PAGE_LIMIT),
})

/** What a client sends (`limit` is coerced from the query string). */
export type PageQuery = { cursor?: string; limit?: number }

/** Same shape as the `userPosts` entries of `GET /feed/items`, so existing Post rows render it. */
export const postItem = z.object({
    postId: z.string(),
    rssLink: z.string(),
    title: z.string().optional(),
    link: z.string(),
    pubDate: z.string(),
    content: z.string(),
    contentSnippet: z.string(),
    imageUrl: z.string().optional(),
    read: z.boolean(),
    favoriteAt: z.string().optional(),
    laterAt: z.string().optional(),
    /** A short social Post: its title is only the start of its plain text. */
    short: z.boolean().optional(),
})

export type PostItem = z.infer<typeof postItem>

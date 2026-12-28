import { z } from "zod"
import {
    failure,
    isoDateTime,
    pageQuery,
    postItem,
    sourceRef,
} from "./common.js"
import { digestFrequency } from "./settings.js"

export const digestSummary = z.object({
    digestId: z.string(),
    frequency: digestFrequency,
    periodStart: isoDateTime,
    periodEnd: isoDateTime,
    createdAt: isoDateTime,
    /** Without Posts muted since, so it can be 0. */
    postCount: z.number().int().min(0),
})

/** Posts of one Source within a Digest, in Digest order. */
export const digestSourceGroup = z.object({
    source: sourceRef,
    posts: z.array(postItem),
})

export type DigestSummaryView = z.infer<typeof digestSummary>
export type DigestSourceGroup = z.infer<typeof digestSourceGroup>

/** Digest history: newest period first, keyset-paginated, kept forever. */
export const listDigestsContract = {
    method: "GET",
    url: "/digests",
    schema: {
        querystring: pageQuery,
        response: {
            200: z.object({
                ok: z.literal(true),
                digests: z.array(digestSummary),
                nextCursor: z.string().nullable(),
            }),
            400: failure,
            401: failure,
        },
    },
} as const

/**
 * One Digest grouped by Source. Posts show their current read/Favorite/Later state;
 * `unreadCount` of `digest.postCount` drives "N of M unread".
 * 404 `digest-not-found` for a missing or another user's Digest.
 */
export const getDigestContract = {
    method: "GET",
    url: "/digests/:digestId",
    schema: {
        params: z.object({ digestId: z.string().min(1) }),
        response: {
            200: z.object({
                ok: z.literal(true),
                digest: digestSummary,
                unreadCount: z.number().int().nonnegative(),
                groups: z.array(digestSourceGroup),
            }),
            401: failure,
            404: failure,
        },
    },
} as const

import { z } from "zod"
import { failure } from "./common.js"

/*
 * Public unsubscribe endpoints (no session). The token is a signed, single-purpose
 * link from an email. Invalid or tampered tokens get 400 `invalid-token`. Applying a
 * token is idempotent and never changes the global Email channel.
 */

export const unsubscribePurpose = z.enum(["source_email", "digest_email"])

const unsubscribeResult = z.object({
    ok: z.literal(true),
    /** `source_email`: Email unchecked for that Subscription. `digest_email`: Digest Email unchecked. */
    purpose: unsubscribePurpose,
    rssLink: z.string().optional(),
    feedTitle: z.string().optional(),
})

export type UnsubscribePurpose = z.infer<typeof unsubscribePurpose>
export type UnsubscribeResult = z.infer<typeof unsubscribeResult>

const token = z.string().min(1).max(2048)

/** Describes what the link will stop, without changing anything (for the confirmation page). */
export const previewUnsubscribeContract = {
    method: "GET",
    url: "/unsubscribe",
    schema: {
        querystring: z.object({ token }),
        response: { 200: unsubscribeResult, 400: failure },
    },
} as const

/** Applies the link's action ("Stop emails from this Source" / "Stop digest emails"). */
export const applyUnsubscribeContract = {
    method: "POST",
    url: "/unsubscribe",
    schema: {
        body: z.object({ token }),
        response: { 200: unsubscribeResult, 400: failure },
    },
} as const

/**
 * RFC 8058 one-click target for the `List-Unsubscribe` header
 * (`List-Unsubscribe-Post: List-Unsubscribe=One-Click`). Mail providers POST
 * `application/x-www-form-urlencoded` with that body; the token is in the query.
 */
export const oneClickUnsubscribeContract = {
    method: "POST",
    url: "/unsubscribe/one-click",
    schema: {
        querystring: z.object({ token }),
        response: { 200: z.object({ ok: z.literal(true) }), 400: failure },
    },
} as const

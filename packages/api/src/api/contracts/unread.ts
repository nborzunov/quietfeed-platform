import { z } from "zod"

/**
 * Unread Posts across the user's active Subscriptions (Subscriptions badge).
 * Lives with the `/feed` routes, so it follows their convention: `userId` in the
 * query must match the session user (401 without a session, 403 otherwise), and
 * errors are `{ error }`, a code.
 */
export const getUnreadTotalContract = {
    method: "GET",
    url: "/feed/unread-total",
    schema: {
        querystring: z.object({ userId: z.string() }),
        response: {
            200: z.object({
                ok: z.literal(true),
                unreadTotal: z.number().int().nonnegative(),
            }),
        },
    },
} as const

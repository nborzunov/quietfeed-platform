import { z } from "zod"
import { failure } from "./common.js"

/*
 * Sign-in by emailed code. These routes need no session, except that
 * `GET /auth/me` answers 401 without one.
 */

/** The signed-in account. */
export const account = z.object({
    id: z.string(),
    email: z.string(),
    /** Global search is switched on for readers. */
    searchEnabled: z.boolean(),
    /** This reader's global search also looks in the text of Posts. */
    searchText: z.boolean(),
})

export type AccountView = z.infer<typeof account>

export const requestSignInCodeContract = {
    method: "POST",
    url: "/auth/sign-in/request",
    schema: {
        body: z.object({ email: z.string() }),
        response: {
            200: z.object({ ok: z.literal(true) }),
            400: failure,
            429: failure,
            502: failure,
            503: failure,
        },
    },
} as const

/** Checks the code and sets the `session` cookie. */
export const verifySignInCodeContract = {
    method: "POST",
    url: "/auth/sign-in/verify",
    schema: {
        body: z.object({
            email: z.string(),
            code: z.string(),
        }),
        response: {
            200: account,
            400: failure,
            401: failure,
            429: failure,
            503: failure,
        },
    },
} as const

/** Ends this browser's session and, given its push address, its push notifications. */
export const signOutContract = {
    method: "POST",
    url: "/auth/sign-out",
    schema: {
        body: z.object({ pushEndpoint: z.string().optional() }).nullish(),
        response: {
            200: z.object({ ok: z.literal(true) }),
        },
    },
} as const

export const getAccountContract = {
    method: "GET",
    url: "/auth/me",
    schema: {
        response: {
            200: account,
            401: failure,
        },
    },
} as const

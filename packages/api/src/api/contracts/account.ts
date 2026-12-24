import { z } from "zod"
import { failure } from "./common.js"

/*
 * The account's exports and its deletion.
 *
 * An export is a file the browser saves, not JSON the client reads, so its 200 is
 * the file's text as sent. The media type and the dated name are in the headers;
 * `exportAccount.ts` versions what the full export holds.
 */
const file = z.string()

/** The Subscriptions and their Topics as OPML. */
export const exportSubscriptionsContract = {
    method: "GET",
    url: "/account/export/subscriptions",
    schema: { response: { 200: file, 401: failure } },
} as const

/** Everything stored for the account, as a JSON file. */
export const exportAccountContract = {
    method: "GET",
    url: "/account/export",
    schema: { response: { 200: file, 401: failure } },
} as const

/** Erases the account; `confirmation` is its email address as the reader typed it. */
export const deleteAccountContract = {
    method: "DELETE",
    url: "/account",
    schema: {
        body: z.object({ confirmation: z.string() }),
        response: {
            200: z.object({ ok: z.literal(true) }),
            400: failure,
            401: failure,
        },
    },
} as const

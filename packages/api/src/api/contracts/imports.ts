import { z } from "zod"
import { failure, isoDateTime } from "./common.js"

/*
 * Importing Subscriptions from a file. The first request only reads the
 * file; the second, the reader's confirmation, sends it again and starts an
 * import run, whose progress comes as `import.progress` events.
 */

/** An OPML file, or the `subscriptions.csv` of Google Takeout. */
const importFile = z.object({ file: z.string() })

/** One feed of the file; without an outcome its turn has not come. */
export const importEntry = z.object({
    link: z.string(),
    title: z.string().optional(),
    outcome: z.enum(["subscribed", "alreadySubscribed", "failed"]).optional(),
    /** Why it failed. */
    error: failure.shape.error.optional(),
})

export const importRun = z.object({
    id: z.string(),
    startedAt: isoDateTime,
    /** Absent while the import runs. */
    finishedAt: isoDateTime.optional(),
    total: z.number().int(),
    done: z.number().int(),
    subscribed: z.number().int(),
    alreadySubscribed: z.number().int(),
    failed: z.number().int(),
    entries: z.array(importEntry),
})

export type ImportRunView = z.infer<typeof importRun>

const started = z.object({ ok: z.literal(true), run: importRun })

/** What the file holds; writes nothing. */
export const previewImportContract = {
    method: "POST",
    url: "/import/preview",
    schema: {
        body: importFile,
        response: {
            200: z.object({
                ok: z.literal(true),
                feeds: z.number().int(),
                groups: z.number().int(),
                alreadySubscribed: z.number().int(),
            }),
            400: failure,
            401: failure,
            413: failure,
        },
    },
} as const

export const startImportContract = {
    method: "POST",
    url: "/import",
    schema: {
        body: importFile,
        response: {
            200: started,
            400: failure,
            401: failure,
            409: failure,
            413: failure,
        },
    },
} as const

/** The reader's latest import run; null before their first. */
export const getImportContract = {
    method: "GET",
    url: "/import",
    schema: {
        response: {
            200: z.object({
                ok: z.literal(true),
                run: importRun.nullable(),
            }),
            401: failure,
        },
    },
} as const

/** Gives the failed feeds of the latest run another turn. */
export const retryImportContract = {
    method: "POST",
    url: "/import/retry",
    schema: {
        response: { 200: started, 401: failure, 404: failure, 409: failure },
    },
} as const

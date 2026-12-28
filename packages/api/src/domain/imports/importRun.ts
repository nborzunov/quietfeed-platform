/**
 * An import run: one confirmed import of one OPML file, with the outcome of
 * each of its feeds. A reader has at most one, their latest.
 */
export type ImportOutcome = "subscribed" | "alreadySubscribed" | "failed"

export type ImportEntry = {
    /** Order in the file, from 0. */
    position: number
    link: string
    title?: string
    /** Where the Subscription goes; null for the root, or once the Topic is gone. */
    topicId: string | null
    /** Absent until the feed's turn came. */
    outcome?: ImportOutcome
    /** Why it failed, as an API error code. */
    error?: string
}

/** What identifies one pass over a run: a retry of its failed feeds is a new round. */
export type ImportRound = { id: string; userId: string; round: number }

export type ImportRun = ImportRound & {
    startedAt: Date
    /** Absent while feeds still wait for their turn. */
    finishedAt?: Date
    entries: ImportEntry[]
}

export type ImportProgress = {
    total: number
    done: number
    subscribed: number
    alreadySubscribed: number
    failed: number
}

export class ImportRunning extends Error {
    constructor() {
        super("An import is still running")
    }
}

export class MissingImportRun extends Error {
    constructor() {
        super("There is no import to try again")
    }
}

export function importProgress(
    entries: readonly Pick<ImportEntry, "outcome">[],
): ImportProgress {
    const count = (outcome: ImportOutcome) =>
        entries.filter((entry) => entry.outcome === outcome).length
    const subscribed = count("subscribed")
    const alreadySubscribed = count("alreadySubscribed")
    const failed = count("failed")
    return {
        total: entries.length,
        done: subscribed + alreadySubscribed + failed,
        subscribed,
        alreadySubscribed,
        failed,
    }
}

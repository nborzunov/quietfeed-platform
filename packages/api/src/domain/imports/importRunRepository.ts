import type {
    ImportEntry,
    ImportOutcome,
    ImportProgress,
    ImportRound,
    ImportRun,
} from "./importRun.js"

export interface ImportRunRepository {
    /** The reader's latest run, its entries in file order. */
    find(userId: string): Promise<ImportRun | null>
    /** Stores a run in place of the reader's earlier one. */
    replace(run: ImportRun): Promise<void>
    /** The next feed whose turn has not come; null when none is left, or the run is gone. */
    nextWaiting(runId: string): Promise<ImportEntry | null>
    /** Stores a waiting feed's outcome; an outcome already stored stays. */
    record(
        runId: string,
        position: number,
        result: { outcome: ImportOutcome; error?: string },
    ): Promise<void>
    progress(runId: string): Promise<ImportProgress>
    /** False when the run is gone or had finished. */
    finish(runId: string, at: Date): Promise<boolean>
    /** Lets the failed feeds of a finished run wait again, as a new round. */
    retryFailed(run: ImportRound): Promise<ImportRound>
    unfinished(): Promise<ImportRound[]>
}

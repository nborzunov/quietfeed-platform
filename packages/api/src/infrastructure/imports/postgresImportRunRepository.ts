import { and, asc, count, eq, isNull, sql } from "drizzle-orm"
import type {
    ImportEntry,
    ImportOutcome,
    ImportProgress,
    ImportRound,
    ImportRun,
} from "../../domain/imports/importRun.js"
import type { ImportRunRepository } from "../../domain/imports/importRunRepository.js"
import { batches } from "../db/batches.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { importEntries, importRuns } from "../db/schema.js"

function toEntry(row: typeof importEntries.$inferSelect): ImportEntry {
    return {
        position: row.position,
        link: row.link,
        topicId: row.topicId,
        ...(row.title !== null ? { title: row.title } : {}),
        ...(row.outcome !== null
            ? { outcome: row.outcome as ImportOutcome }
            : {}),
        ...(row.error !== null ? { error: row.error } : {}),
    }
}

export class PostgresImportRunRepository implements ImportRunRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async find(userId: string): Promise<ImportRun | null> {
        const db = this.database.current
        const [run] = await db
            .select()
            .from(importRuns)
            .where(eq(importRuns.userId, userId))
        if (!run) return null
        const entries = await db
            .select()
            .from(importEntries)
            .where(eq(importEntries.runId, run.id))
            .orderBy(asc(importEntries.position))
        return {
            id: run.id,
            userId: run.userId,
            round: run.round,
            startedAt: run.startedAt,
            ...(run.finishedAt ? { finishedAt: run.finishedAt } : {}),
            entries: entries.map(toEntry),
        }
    }

    async replace(run: ImportRun): Promise<void> {
        await this.database.transaction(async () => {
            const db = this.database.current
            // Its entries go with it.
            await db.delete(importRuns).where(eq(importRuns.userId, run.userId))
            await db.insert(importRuns).values({
                id: run.id,
                userId: run.userId,
                round: run.round,
                startedAt: run.startedAt,
                finishedAt: run.finishedAt ?? null,
            })
            for (const batch of batches(run.entries))
                await db.insert(importEntries).values(
                    batch.map((entry) => ({
                        runId: run.id,
                        position: entry.position,
                        link: entry.link,
                        title: entry.title ?? null,
                        topicId: entry.topicId,
                        outcome: entry.outcome ?? null,
                        error: entry.error ?? null,
                    })),
                )
        })
    }

    async nextWaiting(runId: string): Promise<ImportEntry | null> {
        const [row] = await this.database.current
            .select()
            .from(importEntries)
            .where(
                and(
                    eq(importEntries.runId, runId),
                    isNull(importEntries.outcome),
                ),
            )
            .orderBy(asc(importEntries.position))
            .limit(1)
        return row ? toEntry(row) : null
    }

    async record(
        runId: string,
        position: number,
        result: { outcome: ImportOutcome; error?: string },
    ): Promise<void> {
        await this.database.current
            .update(importEntries)
            .set({ outcome: result.outcome, error: result.error ?? null })
            .where(
                and(
                    eq(importEntries.runId, runId),
                    eq(importEntries.position, position),
                    isNull(importEntries.outcome),
                ),
            )
    }

    async progress(runId: string): Promise<ImportProgress> {
        const having = (outcome: ImportOutcome) =>
            sql<number>`count(*) filter (where ${importEntries.outcome} = ${outcome})`.mapWith(
                Number,
            )
        const [row] = await this.database.current
            .select({
                total: count(),
                done: count(importEntries.outcome),
                subscribed: having("subscribed"),
                alreadySubscribed: having("alreadySubscribed"),
                failed: having("failed"),
            })
            .from(importEntries)
            .where(eq(importEntries.runId, runId))
        return row!
    }

    async finish(runId: string, at: Date): Promise<boolean> {
        const finished = await this.database.current
            .update(importRuns)
            .set({ finishedAt: at })
            .where(and(eq(importRuns.id, runId), isNull(importRuns.finishedAt)))
            .returning({ id: importRuns.id })
        return finished.length > 0
    }

    async retryFailed({
        id,
        userId,
        round,
    }: ImportRound): Promise<ImportRound> {
        return this.database.transaction(async () => {
            const db = this.database.current
            await db
                .update(importEntries)
                .set({ outcome: null, error: null })
                .where(
                    and(
                        eq(importEntries.runId, id),
                        eq(importEntries.outcome, "failed"),
                    ),
                )
            await db
                .update(importRuns)
                .set({ finishedAt: null, round: round + 1 })
                .where(eq(importRuns.id, id))
            return { id, userId, round: round + 1 }
        })
    }

    unfinished(): Promise<ImportRound[]> {
        return this.database.current
            .select({
                id: importRuns.id,
                userId: importRuns.userId,
                round: importRuns.round,
            })
            .from(importRuns)
            .where(isNull(importRuns.finishedAt))
            .orderBy(asc(importRuns.startedAt))
    }
}

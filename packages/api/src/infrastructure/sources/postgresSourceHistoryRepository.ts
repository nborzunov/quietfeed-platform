import { and, asc, eq, inArray, lte, notExists, sql } from "drizzle-orm"
import {
    InvalidSourceHistory,
    SOURCE_HISTORY_STATES,
    SourceHistory,
    type SourceHistoryState,
} from "../../domain/sources/sourceHistory.js"
import type { SourceHistoryRepository } from "../../domain/sources/sourceHistoryRepository.js"
import type { PlatformGroup } from "../../domain/sources/platformHealth.js"
import type { PlatformName } from "../../domain/sources/sourceLink.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { sourceHistories, sources } from "../db/schema.js"

function toState(value: string): SourceHistoryState {
    const state = SOURCE_HISTORY_STATES.find((known) => known === value)
    if (state) return state
    throw new InvalidSourceHistory("State is invalid")
}

function toHistory(row: typeof sourceHistories.$inferSelect): SourceHistory {
    return new SourceHistory({
        rssLink: row.rssLink,
        state: toState(row.state),
        ...(row.cursor !== null ? { cursor: row.cursor } : {}),
        pages: row.pages,
        loaded: row.loaded,
        failures: row.failures,
        startedAt: row.startedAt,
        updatedAt: row.updatedAt,
        ...(row.error !== null ? { error: row.error } : {}),
        ...(row.checkpoint !== null && row.checkpointPages !== null
            ? {
                  checkpoint: {
                      fingerprint: row.checkpoint,
                      pages: row.checkpointPages,
                  },
              }
            : {}),
    })
}

function toRow(history: SourceHistory) {
    return {
        rssLink: history.rssLink,
        state: history.state,
        cursor: history.cursor ?? null,
        pages: history.pages,
        loaded: history.loaded,
        failures: history.failures,
        startedAt: history.startedAt,
        updatedAt: history.updatedAt,
        error: history.error ?? null,
        checkpoint: history.checkpoint?.fingerprint ?? null,
        checkpointPages: history.checkpoint?.pages ?? null,
    }
}

export class PostgresSourceHistoryRepository implements SourceHistoryRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async start(history: SourceHistory): Promise<boolean> {
        const inserted = await this.database.current
            .insert(sourceHistories)
            .values(toRow(history))
            .onConflictDoNothing({ target: sourceHistories.rssLink })
            .returning({ rssLink: sourceHistories.rssLink })
        return inserted.length > 0
    }

    async find(rssLink: string): Promise<SourceHistory | null> {
        const [row] = await this.database.current
            .select()
            .from(sourceHistories)
            .where(eq(sourceHistories.rssLink, rssLink))
        return row ? toHistory(row) : null
    }

    async lockForPage(rssLink: string): Promise<SourceHistory | null> {
        // The Source row first, as account erasure locks it before deleting
        // this row: the other order deadlocks with it. KEY SHARE is what the
        // page's Post inserts take anyway, and a crawl's upsert never waits on it.
        await this.database.current
            .select({ rssLink: sources.rssLink })
            .from(sources)
            .where(eq(sources.rssLink, rssLink))
            .for("key share")
        const [row] = await this.database.current
            .select()
            .from(sourceHistories)
            .where(eq(sourceHistories.rssLink, rssLink))
            .for("update")
        return row ? toHistory(row) : null
    }

    async save(history: SourceHistory): Promise<void> {
        const { rssLink: _rssLink, ...changes } = toRow(history)
        await this.database.current
            .update(sourceHistories)
            .set(changes)
            .where(eq(sourceHistories.rssLink, history.rssLink))
    }

    /** Not of these platforms. */
    #except(platforms: readonly PlatformName[]) {
        if (platforms.length === 0) return undefined
        return notExists(
            this.database.current
                .select({ one: sql`1` })
                .from(sources)
                .where(
                    and(
                        eq(sources.rssLink, sourceHistories.rssLink),
                        inArray(sources.platform, [...platforms]),
                    ),
                ),
        )
    }

    async listLoading(
        limit: number,
        except: readonly PlatformName[],
    ): Promise<SourceHistory[]> {
        const rows = await this.database.current
            .select()
            .from(sourceHistories)
            .where(
                and(eq(sourceHistories.state, "loading"), this.#except(except)),
            )
            .orderBy(asc(sourceHistories.updatedAt))
            .limit(limit)
        return rows.map(toHistory)
    }

    async listFailedBefore(
        failedBefore: Date,
        limit: number,
        except: readonly PlatformName[],
    ): Promise<SourceHistory[]> {
        // One row per Source that ever loaded older Posts: a scan stays small.
        const rows = await this.database.current
            .select()
            .from(sourceHistories)
            .where(
                and(
                    eq(sourceHistories.state, "failed"),
                    lte(sourceHistories.updatedAt, failedBefore),
                    this.#except(except),
                ),
            )
            .orderBy(asc(sourceHistories.updatedAt))
            .limit(limit)
        return rows.map(toHistory)
    }

    async listUnreachable(platform: PlatformGroup): Promise<string[]> {
        const rows = await this.database.current
            .select({ rssLink: sourceHistories.rssLink })
            .from(sourceHistories)
            .innerJoin(sources, eq(sources.rssLink, sourceHistories.rssLink))
            .where(
                and(
                    eq(sourceHistories.state, "unreachable"),
                    eq(sources.platform, platform),
                ),
            )
            .orderBy(asc(sourceHistories.rssLink))
        return rows.map((row) => row.rssLink)
    }

    async listLoadingOf(rssLinks: string[]): Promise<SourceHistory[]> {
        if (rssLinks.length === 0) return []
        const rows = await this.database.current
            .select()
            .from(sourceHistories)
            .where(
                and(
                    inArray(sourceHistories.rssLink, rssLinks),
                    eq(sourceHistories.state, "loading"),
                ),
            )
        return rows.map(toHistory)
    }

    async statesByLinks(
        rssLinks: string[],
    ): Promise<Map<string, SourceHistoryState>> {
        if (rssLinks.length === 0) return new Map()
        const rows = await this.database.current
            .select({
                rssLink: sourceHistories.rssLink,
                state: sourceHistories.state,
            })
            .from(sourceHistories)
            .where(inArray(sourceHistories.rssLink, rssLinks))
        return new Map(rows.map((row) => [row.rssLink, toState(row.state)]))
    }
}

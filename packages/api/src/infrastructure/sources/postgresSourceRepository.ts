import {
    and,
    eq,
    exists,
    getTableColumns,
    gt,
    inArray,
    isNull,
    like,
    lte,
    ne,
    not,
    or,
    sql,
} from "drizzle-orm"
import {
    InvalidSource,
    Source,
    type SourceKind,
} from "../../domain/sources/source.js"
import {
    platformGroupOf,
    type PlatformGroup,
} from "../../domain/sources/platformHealth.js"
import { siteOf } from "../../domain/sources/site.js"
import type { PlatformName } from "../../domain/sources/sourceLink.js"
import type {
    DueSource,
    SourceRepository,
} from "../../domain/sources/sourceRepository.js"
import type {
    RefreshMode,
    RefreshState,
} from "../../domain/sources/refreshPolicy.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { siteWaits, sources, subscriptions } from "../db/schema.js"
import { RefreshTurns } from "./refreshTurns.js"

// Drizzle uses the first selected column to detect a missing left-joined row.
const { rssLink, ...sourceColumns } = getTableColumns(sources)
export const joinedSourceColumns = { rssLink, ...sourceColumns }

function toKind(value: string | null): SourceKind | undefined {
    if (value === null) return undefined
    if (value === "video" || value === "podcast" || value === "posts")
        return value
    throw new InvalidSource("Kind is invalid")
}

/** A reader who opened the app may have brought the next check forward. */
function toRefreshState(row: typeof sources.$inferSelect) {
    if (!row.refreshState) return undefined
    const state = JSON.parse(row.refreshState) as RefreshState
    if (state.dueAt !== undefined && row.dueAt)
        state.dueAt = Math.min(state.dueAt, row.dueAt.getTime())
    return state
}

/** How much earlier than the others a popular Source counts as due. */
const POPULAR_AHEAD = sql`interval '1 hour'`

export function toSource(row: typeof sources.$inferSelect): Source {
    return new Source({
        refreshState: toRefreshState(row),
        rssLink: row.rssLink,
        title: row.title ?? undefined,
        kind: toKind(row.kind),
        imageUrl: row.imageUrl ?? undefined,
        lastFetchAt: new Date(row.lastFetchAt),
    })
}

export class PostgresSourceRepository implements SourceRepository {
    private readonly refreshTurns = new RefreshTurns()

    constructor(private readonly database: DatabaseHandle) {}

    async serializeRefresh<T>(
        rssLink: string,
        work: (overlapped?: boolean) => Promise<T>,
        mode: RefreshMode,
    ): Promise<T> {
        // The turn comes first: waiting for the lock takes a connection too.
        return this.refreshTurns.run(mode, () =>
            this.database.withLock(rssLink, work),
        )
    }

    async lockForSubscribe(rssLink: string): Promise<Source | null> {
        // The crawl transaction upserts this row first, so a share lock waits for
        // it to commit and blocks the next crawl's upsert until we commit.
        const [row] = await this.database.current
            .select()
            .from(sources)
            .where(eq(sources.rssLink, rssLink))
            .for("share")
        return row ? toSource(row) : null
    }

    async list(): Promise<Source[]> {
        const rows = await this.database.current.select().from(sources)
        return rows.map(toSource)
    }

    async listDue(
        now: Date,
        options: { limit: number; perSite: number },
    ): Promise<DueSource[]> {
        const db = this.database.current
        const site = sql<string>`coalesce(${sources.site}, ${sources.rssLink})`
        const rank = sql`${sources.dueAt} - case when ${sources.popular} then ${POPULAR_AHEAD} else interval '0' end`
        const followed = db
            .select({ one: sql`1` })
            .from(subscriptions)
            .where(
                and(
                    eq(subscriptions.rssLink, sources.rssLink),
                    isNull(subscriptions.removedAt),
                ),
            )
        const waiting = db
            .select({ one: sql`1` })
            .from(siteWaits)
            .where(and(eq(siteWaits.site, site), gt(siteWaits.until, now)))
        const due = db
            .select({
                rssLink: sources.rssLink,
                site: site.as("due_site"),
                rank: sql`${rank}`.as("rank"),
                place: sql<number>`row_number() over (partition by ${site} order by ${rank}, ${sources.rssLink})`.as(
                    "place",
                ),
            })
            .from(sources)
            .where(
                and(
                    lte(sources.dueAt, now),
                    exists(followed),
                    not(exists(waiting)),
                ),
            )
            .as("due")
        return db
            .select({ rssLink: due.rssLink, site: due.site })
            .from(due)
            .where(lte(due.place, options.perSite))
            .orderBy(due.rank, due.rssLink)
            .limit(options.limit)
    }

    async postponeDue(
        platforms: readonly PlatformName[],
        now: Date,
        withinMs: number,
    ): Promise<void> {
        if (platforms.length === 0) return
        await this.database.current
            .update(sources)
            .set({
                dueAt: sql`${now.toISOString()}::timestamptz + random() * ${withinMs} * interval '1 millisecond'`,
            })
            .where(
                and(
                    lte(sources.dueAt, now),
                    inArray(sources.platform, [...platforms]),
                ),
            )
    }

    async listUnreachable(platform: PlatformGroup): Promise<string[]> {
        const rows = await this.database.current
            .select({ rssLink: sources.rssLink })
            .from(sources)
            .where(and(isNull(sources.dueAt), eq(sources.platform, platform)))
            .orderBy(sources.rssLink)
        return rows.map((row) => row.rssLink)
    }

    async bringForward(rssLinks: readonly string[], at: Date): Promise<void> {
        if (rssLinks.length === 0) return
        await this.database.current
            .update(sources)
            .set({ dueAt: at })
            .where(
                and(
                    inArray(sources.rssLink, [...rssLinks]),
                    gt(sources.dueAt, at),
                ),
            )
    }

    async listByLinks(rssLinks: string[]): Promise<Source[]> {
        if (rssLinks.length === 0) return []

        const rows = await this.database.current
            .select()
            .from(sources)
            .where(inArray(sources.rssLink, rssLinks))
        return rows.map(toSource)
    }

    async findByLink(rssLink: string): Promise<Source | null> {
        const rows = await this.database.current
            .select()
            .from(sources)
            .where(eq(sources.rssLink, rssLink))
            .limit(1)
        const row = rows[0]
        if (!row) return null
        return toSource(row)
    }

    async anyReachedSince(since: Date, except?: string): Promise<boolean> {
        const [row] = await this.database.current
            .select({ rssLink: sources.rssLink })
            .from(sources)
            .where(
                and(
                    gt(sources.lastFetchAt, since),
                    except === undefined
                        ? undefined
                        : ne(sources.rssLink, except),
                ),
            )
            .limit(1)
        return row !== undefined
    }

    async neighboursReadable(
        rssLink: string,
        links: readonly string[],
        since: Date,
    ): Promise<boolean | undefined> {
        const state = sql`${sources.refreshState}::jsonb`
        const [row] = await this.database.current
            .select({
                readable: sql<
                    boolean | null
                >`bool_or(${state} ->> 'error' is null)`,
            })
            .from(sources)
            .where(
                and(
                    ne(sources.rssLink, rssLink),
                    or(
                        ...links.map((link) =>
                            like(
                                sources.rssLink,
                                link
                                    .replace(/[\\%_]/g, "\\$&")
                                    .replaceAll("*", "%"),
                            ),
                        ),
                    ),
                    sql`(${state} ->> 'attemptAt')::numeric > ${since.getTime()}`,
                ),
            )
        return row?.readable ?? undefined
    }

    async save(source: Source): Promise<void> {
        const stored = {
            title: source.title ?? null,
            kind: source.kind ?? null,
            imageUrl: source.imageUrl ?? null,
            lastFetchAt: source.lastFetchAt,
            refreshState: JSON.stringify(source.refresh.state),
            site: siteOf(source.rssLink),
            platform: platformGroupOf(source.rssLink),
            dueAt: source.nextCheckAt ?? null,
            popular: source.refresh.state.pace === "popular",
        }
        await this.database.current
            .insert(sources)
            .values({ rssLink: source.rssLink, ...stored })
            .onConflictDoUpdate({ target: sources.rssLink, set: stored })
    }
}

import { and, asc, eq, exists, isNull, like, lte, not, sql } from "drizzle-orm"
import type { NoticeLease } from "../../domain/sources/noticeLease.js"
import type { NoticeLeaseRepository } from "../../domain/sources/noticeLeaseRepository.js"
import { youtubeFeedLink } from "../../domain/sources/sourceLink.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { noticeLeases, sources, subscriptions } from "../db/schema.js"

/** Only channels: YouTube's hub knows no playlists. */
const CHANNELS = `${youtubeFeedLink("UC")}%`

function toLease(row: typeof noticeLeases.$inferSelect): NoticeLease {
    return {
        rssLink: row.rssLink,
        address: row.address,
        secret: row.secret,
        askedAt: row.askedAt ?? undefined,
        leaseUntil: row.leaseUntil ?? undefined,
        noticedAt: row.noticedAt ?? undefined,
        ending: row.ending,
    }
}

export class PostgresNoticeLeaseRepository implements NoticeLeaseRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async find(rssLink: string): Promise<NoticeLease | undefined> {
        return this.#one(eq(noticeLeases.rssLink, rssLink))
    }

    async findByAddress(address: string): Promise<NoticeLease | undefined> {
        return this.#one(eq(noticeLeases.address, address))
    }

    async listWithout(limit: number): Promise<string[]> {
        const db = this.database.current
        const rows = await db
            .select({ rssLink: sources.rssLink })
            .from(sources)
            .where(
                and(
                    like(sources.rssLink, CHANNELS),
                    this.#followed(sources.rssLink),
                    not(
                        exists(
                            db
                                .select({ one: sql`1` })
                                .from(noticeLeases)
                                .where(
                                    eq(noticeLeases.rssLink, sources.rssLink),
                                ),
                        ),
                    ),
                ),
            )
            .orderBy(asc(sources.rssLink))
            .limit(limit)
        return rows.map((row) => row.rssLink)
    }

    async add(
        leases: readonly Pick<NoticeLease, "rssLink" | "address" | "secret">[],
        now: Date,
    ): Promise<void> {
        if (leases.length === 0) return
        await this.database.current
            .insert(noticeLeases)
            .values(
                leases.map(({ rssLink, address, secret }) => ({
                    rssLink,
                    address,
                    secret,
                    askAt: now,
                })),
            )
            .onConflictDoNothing()
    }

    async matchFollowers(now: Date): Promise<void> {
        const followed = this.#followed(noticeLeases.rssLink)
        await this.database.current
            .update(noticeLeases)
            .set({ ending: not(followed), askAt: now })
            .where(sql`${noticeLeases.ending} = ${followed}`)
    }

    async listDue(now: Date, limit: number): Promise<NoticeLease[]> {
        const rows = await this.database.current
            .select()
            .from(noticeLeases)
            .where(lte(noticeLeases.askAt, now))
            .orderBy(asc(noticeLeases.askAt), asc(noticeLeases.rssLink))
            .limit(limit)
        return rows.map(toLease)
    }

    async asked(rssLink: string, at: Date, askAgainAt: Date): Promise<void> {
        await this.#set(rssLink, { askedAt: at, askAt: askAgainAt })
    }

    async confirmed(
        rssLink: string,
        until: Date,
        renewAt: Date,
    ): Promise<void> {
        await this.#set(rssLink, { leaseUntil: until, askAt: renewAt })
    }

    async ended(rssLink: string, askAgainAt: Date): Promise<void> {
        await this.#set(rssLink, { leaseUntil: null, askAt: askAgainAt })
    }

    async noticed(rssLink: string, at: Date): Promise<void> {
        await this.#set(rssLink, { noticedAt: at })
    }

    async remove(rssLink: string): Promise<void> {
        await this.database.current
            .delete(noticeLeases)
            .where(eq(noticeLeases.rssLink, rssLink))
    }

    async #one(where: ReturnType<typeof eq>) {
        const [row] = await this.database.current
            .select()
            .from(noticeLeases)
            .where(where)
        return row && toLease(row)
    }

    async #set(
        rssLink: string,
        values: Partial<typeof noticeLeases.$inferInsert>,
    ): Promise<void> {
        await this.database.current
            .update(noticeLeases)
            .set(values)
            .where(eq(noticeLeases.rssLink, rssLink))
    }

    #followed(link: typeof sources.rssLink | typeof noticeLeases.rssLink) {
        return exists(
            this.database.current
                .select({ one: sql`1` })
                .from(subscriptions)
                .where(
                    and(
                        eq(subscriptions.rssLink, link),
                        isNull(subscriptions.removedAt),
                    ),
                ),
        )
    }
}

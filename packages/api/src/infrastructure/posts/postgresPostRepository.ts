import {
    and,
    asc,
    desc,
    eq,
    gt,
    gte,
    inArray,
    isNotNull,
    isNull,
    lt,
    lte,
    ne,
    notExists,
    or,
    type SQL,
    sql,
} from "drizzle-orm"
import { unionAll } from "drizzle-orm/pg-core"
import {
    leadImageUrl,
    newestFirst,
    Post,
    type PostSummary,
} from "../../domain/posts/post.js"
import {
    ARTICLE_LOST_MS,
    ARTICLE_RETRY_MS,
    ARTICLE_TRIES,
} from "../../domain/posts/fullArticle.js"
import type {
    ArticleClaim,
    DiscoveryPeriod,
    OlderImagePost,
    PostRepository,
} from "../../domain/posts/postRepository.js"
import { batches } from "../db/batches.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { imageAssets, posts, subscriptions, userPosts } from "../db/schema.js"

export function toPost(row: typeof posts.$inferSelect): Post {
    return new Post({
        id: row.id,
        rssLink: row.rssLink,
        title: row.title,
        link: row.link,
        publishedAt: row.pubDate ?? undefined,
        content: row.content,
        contentSnippet: row.contentSnippet,
        summary: row.summary,
        imageUrl: row.imageUrl ?? undefined,
        discoveredAt: row.discoveredAt ?? undefined,
        isShort: row.isShort ?? undefined,
        audioUrl: row.audioUrl ?? undefined,
        lengthSeconds: row.lengthSeconds ?? undefined,
        article: row.articleState ?? undefined,
    })
}

export function toPostSummary(
    row: Pick<
        typeof posts.$inferSelect,
        | "id"
        | "rssLink"
        | "title"
        | "link"
        | "pubDate"
        | "contentSnippet"
        | "imageUrl"
        | "discoveredAt"
        | "lengthSeconds"
    > & { leadImageTag: string | null },
): PostSummary {
    const lead = row.leadImageTag
        ? leadImageUrl(row.leadImageTag, row.link)
        : undefined
    return {
        ...(lead ? { leadImageUrl: lead } : {}),
        id: row.id,
        rssLink: row.rssLink,
        title: row.title,
        link: row.link,
        ...(row.pubDate ? { publishedAt: row.pubDate } : {}),
        contentSnippet: row.contentSnippet,
        ...(row.imageUrl ? { imageUrl: row.imageUrl } : {}),
        ...(row.discoveredAt ? { discoveredAt: row.discoveredAt } : {}),
        ...(row.lengthSeconds ? { lengthSeconds: row.lengthSeconds } : {}),
    }
}

/** What a saved Post's content becomes: a loaded full article outlives the feed's text. */
const keptContent = sql`case when ${posts.articleState} = 'ready' then ${posts.content} else excluded.content end`
/** Its length stays with it; otherwise a new one replaces the old. */
const keptLength = sql`case when ${posts.articleState} = 'ready' then ${posts.lengthSeconds} else coalesce(excluded.length_seconds, ${posts.lengthSeconds}) end`

export class PostgresPostRepository implements PostRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async publicationsByLinks(rssLinks: string[]) {
        if (rssLinks.length === 0) return new Map()
        const rows = await this.database.current
            .select({
                rssLink: posts.rssLink,
                count: sql<number>`cast(count(*) as int)`,
                latestAt: sql<Date | null>`max(${posts.pubDate})`.mapWith(
                    posts.pubDate,
                ),
            })
            .from(posts)
            .where(inArray(posts.rssLink, rssLinks))
            .groupBy(posts.rssLink)
        return new Map(
            rows.map((row) => [
                row.rssLink,
                {
                    count: row.count,
                    ...(row.latestAt ? { latestAt: row.latestAt } : {}),
                },
            ]),
        )
    }

    async listByLink(rssLink: string): Promise<Post[]> {
        const rows = await this.database.current
            .select()
            .from(posts)
            .where(eq(posts.rssLink, rssLink))
        return newestFirst(rows.map(toPost))
    }

    /**
     * Two walks of `posts_rss_link_published_idx`, whose ties run the other
     * way: the Posts newer than the `limit`-th one's time, then those that
     * share it. A Source whose Posts are all undated is one long tie, so
     * sorting it would read them all. When more Posts share that time than
     * fit, the database's collation picks them, as in the Post lists.
     */
    async listNewest(rssLink: string, limit: number): Promise<Post[]> {
        const db = this.database.current
        const ofSource = eq(posts.rssLink, rssLink)
        const time = sql`coalesce(${posts.pubDate}, '-infinity'::timestamptz)`
        const lastTime = db
            .select({ time })
            .from(posts)
            .where(ofSource)
            .orderBy(desc(time))
            .offset(limit - 1)
            .limit(1)
        // Fewer Posts than the limit: all dated ones, then the undated.
        const boundary = sql`coalesce(${lastTime}, '-infinity'::timestamptz)`
        const rows = await unionAll(
            db
                .select()
                .from(posts)
                .where(and(ofSource, gt(time, boundary)))
                .orderBy(desc(time))
                .limit(limit),
            db
                .select()
                .from(posts)
                .where(and(ofSource, eq(time, boundary)))
                .orderBy(asc(posts.id))
                .limit(limit),
        )
        return newestFirst(rows.map(toPost)).slice(0, limit)
    }

    async listByIds(ids: string[]): Promise<Post[]> {
        const found: Post[] = []
        for (const batch of batches(ids)) {
            const rows = await this.database.current
                .select()
                .from(posts)
                .where(inArray(posts.id, batch))
            found.push(...rows.map(toPost))
        }
        return found
    }

    async storedIds(rssLink: string, postIds: string[]): Promise<Set<string>> {
        return this.idsAmong(postIds, eq(posts.rssLink, rssLink))
    }

    async existingIds(postIds: string[]): Promise<Set<string>> {
        return this.idsAmong(postIds)
    }

    /** The stored ones of `postIds`, a batch per query. */
    private async idsAmong(postIds: string[], condition?: SQL) {
        const found = new Set<string>()
        for (const batch of batches(postIds)) {
            const rows = await this.database.current
                .select({ id: posts.id })
                .from(posts)
                .where(and(condition, inArray(posts.id, batch)))
            for (const { id } of rows) found.add(id)
        }
        return found
    }

    async listAfter(
        afterId: string | undefined,
        limit: number,
    ): Promise<Post[]> {
        // Both the filter and the order use the column collation, so the cursor stays consistent.
        const rows = await this.database.current
            .select()
            .from(posts)
            .where(afterId === undefined ? undefined : gt(posts.id, afterId))
            .orderBy(asc(posts.id))
            .limit(limit)
        return rows.map(toPost)
    }

    async listDiscoveredWhileSubscribed(
        userId: string,
        period: DiscoveryPeriod,
    ): Promise<Pick<Post, "id" | "rssLink" | "title">[]> {
        return this.database.current
            .select({
                id: posts.id,
                rssLink: posts.rssLink,
                title: posts.title,
            })
            .from(posts)
            .innerJoin(
                subscriptions,
                and(
                    eq(subscriptions.rssLink, posts.rssLink),
                    eq(subscriptions.userId, userId),
                ),
            )
            .leftJoin(
                userPosts,
                and(
                    eq(userPosts.userId, userId),
                    eq(userPosts.postId, posts.id),
                ),
            )
            .where(
                and(
                    gte(posts.discoveredAt, period.start),
                    lt(posts.discoveredAt, period.end),
                    gte(posts.discoveredAt, subscriptions.subscribedAt),
                    or(
                        isNull(subscriptions.removedAt),
                        lt(posts.discoveredAt, subscriptions.removedAt),
                    ),
                    isNull(userPosts.mutedAt),
                ),
            )
            .orderBy(desc(posts.discoveredAt), asc(posts.id))
    }

    async saveAll(input: Post[]): Promise<Post[]> {
        const byId = new Map<string, Post>()
        for (const post of input) {
            byId.set(post.id, post)
        }
        const rows = [...byId.values()]
        if (rows.length === 0) return []

        // Batches, as in `addOlder`: a poll may be a whole huge catalogue.
        const saved: { id: string; inserted: boolean }[] = []
        for (const batch of batches(rows)) {
            const stored = await this.database.current
                .insert(posts)
                .values(
                    batch.map((post) => ({
                        id: post.id,
                        rssLink: post.rssLink,
                        title: post.title,
                        link: post.link,
                        pubDate: post.publishedAt ?? null,
                        content: post.content,
                        contentSnippet: post.contentSnippet,
                        summary: post.summary,
                        imageUrl: post.imageUrl ?? null,
                        // Told once, when the Post is found.
                        isShort: post.isShort ?? null,
                        audioUrl: post.audioUrl ?? null,
                        lengthSeconds: post.lengthSeconds ?? null,
                    })),
                )
                .onConflictDoUpdate({
                    target: posts.id,
                    set: {
                        title: sql`excluded.title`,
                        link: sql`excluded.link`,
                        pubDate: sql`excluded.pub_date`,
                        content: keptContent,
                        contentSnippet: sql`excluded.content_snippet`,
                        summary: sql`excluded.summary`,
                        imageUrl: sql`coalesce(excluded.image_url, ${posts.imageUrl})`,
                        audioUrl: sql`coalesce(excluded.audio_url, ${posts.audioUrl})`,
                        lengthSeconds: keptLength,
                    },
                    // A Post stays with the Source that first stored it: another
                    // Source listing the same id changes nothing. Nor is a Post
                    // that did not change written again.
                    setWhere: sql`${posts.rssLink} = excluded.rss_link and (${posts.title}, ${posts.link}, ${posts.pubDate}, ${posts.content}, ${posts.contentSnippet}, ${posts.summary}, ${posts.imageUrl}, ${posts.audioUrl}, ${posts.lengthSeconds}) is distinct from (excluded.title, excluded.link, excluded.pub_date, ${keptContent}, excluded.content_snippet, excluded.summary, coalesce(excluded.image_url, ${posts.imageUrl}), coalesce(excluded.audio_url, ${posts.audioUrl}), ${keptLength})`,
                })
                // A row this statement inserted has no deleting transaction yet.
                .returning({ id: posts.id, inserted: sql<boolean>`xmax = 0` })
            saved.push(...stored)
        }
        const withheld = rows.filter((post) => post.imageWithheld)
        for (const batch of batches(withheld))
            await this.database.current
                .update(posts)
                .set({ imageUrl: null })
                .where(
                    or(
                        ...batch.map((post) =>
                            and(
                                eq(posts.id, post.id),
                                eq(posts.rssLink, post.rssLink),
                            ),
                        ),
                    ),
                )
        return saved.flatMap(({ id, inserted }) => {
            const post = inserted ? byId.get(id) : undefined
            return post ? [post] : []
        })
    }

    async claimArticle(postId: string, now: Date): Promise<ArticleClaim> {
        const before = (ms: number) => new Date(now.getTime() - ms)
        const db = this.database.current
        const [claimed] = await db
            .update(posts)
            .set({
                articleState: "loading",
                articleTries: sql`${posts.articleTries} + 1`,
                articleTriedAt: now,
            })
            .where(
                and(
                    eq(posts.id, postId),
                    lt(posts.articleTries, ARTICLE_TRIES),
                    or(
                        isNull(posts.articleState),
                        and(
                            eq(posts.articleState, "failed"),
                            lte(posts.articleTriedAt, before(ARTICLE_RETRY_MS)),
                        ),
                        and(
                            eq(posts.articleState, "loading"),
                            lte(posts.articleTriedAt, before(ARTICLE_LOST_MS)),
                        ),
                    ),
                ),
            )
            .returning({ tries: posts.articleTries })
        if (claimed) return { claimed: true, tries: claimed.tries }
        const [row] = await db
            .select({
                state: posts.articleState,
                triedAt: posts.articleTriedAt,
            })
            .from(posts)
            .where(eq(posts.id, postId))
        // Lost with its last try.
        const isLost =
            row?.state === "loading" && row.triedAt! <= before(ARTICLE_LOST_MS)
        return {
            claimed: false,
            state: isLost ? "failed" : (row?.state ?? "none"),
        }
    }

    async endArticle(
        postId: string,
        result:
            | { state: "ready"; content: string; lengthSeconds?: number }
            | { state: "none" | "failed" },
    ): Promise<void> {
        await this.database.current
            .update(posts)
            .set({
                articleState: result.state,
                ...(result.state === "ready"
                    ? {
                          content: result.content,
                          lengthSeconds: result.lengthSeconds ?? null,
                      }
                    : {}),
            })
            .where(and(eq(posts.id, postId), eq(posts.articleState, "loading")))
    }

    async lengthUnknown(rssLink: string, postIds: string[]): Promise<string[]> {
        const unknown: string[] = []
        for (const batch of batches(postIds)) {
            const rows = await this.database.current
                .select({ id: posts.id })
                .from(posts)
                .where(
                    and(
                        eq(posts.rssLink, rssLink),
                        inArray(posts.id, batch),
                        isNull(posts.lengthSeconds),
                    ),
                )
            unknown.push(...rows.map(({ id }) => id))
        }
        return unknown
    }

    async forgetLengths(rssLink: string): Promise<void> {
        await this.database.current
            .update(posts)
            .set({ lengthSeconds: null })
            .where(
                and(eq(posts.rssLink, rssLink), isNotNull(posts.lengthSeconds)),
            )
    }

    async recordLengths(lengths: ReadonlyMap<string, number>): Promise<void> {
        for (const batch of batches([...lengths])) {
            const values = sql.join(
                batch.map(([id, length]) => sql`(${id}, ${length}::int)`),
                sql`, `,
            )
            await this.database.current.execute(
                sql`update ${posts} set "length_seconds" = told.length from (values ${values}) as told(id, length) where ${posts.id} = told.id and ${posts.lengthSeconds} is null`,
            )
        }
    }

    async shortUnknown(
        rssLink: string,
        postIds: string[],
        since: Date,
    ): Promise<string[]> {
        if (postIds.length === 0) return []
        const rows = await this.database.current
            .select({ id: posts.id })
            .from(posts)
            .where(
                and(
                    eq(posts.rssLink, rssLink),
                    inArray(posts.id, postIds),
                    isNull(posts.isShort),
                    gte(posts.discoveredAt, since),
                ),
            )
        return rows.map(({ id }) => id)
    }

    async recordShorts(isShort: ReadonlyMap<string, boolean>): Promise<void> {
        for (const answer of [true, false]) {
            const ids = [...isShort].flatMap(([id, short]) =>
                short === answer ? [id] : [],
            )
            if (ids.length > 0)
                await this.database.current
                    .update(posts)
                    .set({ isShort: answer })
                    .where(and(inArray(posts.id, ids), isNull(posts.isShort)))
        }
    }

    async addOlder(input: Post[]): Promise<Post[]> {
        const byId = new Map<string, Post>()
        for (const post of input)
            if (!byId.has(post.id)) byId.set(post.id, post)
        const rows = [...byId.values()]
        if (rows.length === 0) return []

        // A page may be a whole huge feed: batches keep each statement under
        // PostgreSQL's 65,535 bind parameters.
        const inserted: { id: string }[] = []
        for (const batch of batches(rows)) {
            const added = await this.database.current
                .insert(posts)
                .values(
                    batch.map((post) => ({
                        id: post.id,
                        rssLink: post.rssLink,
                        title: post.title,
                        link: post.link,
                        pubDate: post.publishedAt ?? null,
                        content: post.content,
                        contentSnippet: post.contentSnippet,
                        summary: post.summary,
                        imageUrl: post.imageUrl ?? null,
                        audioUrl: post.audioUrl ?? null,
                        lengthSeconds: post.lengthSeconds ?? null,
                        // Never new: no Digest lists it.
                        discoveredAt: null,
                    })),
                )
                // Polling (or another Source) stored it first: keep that row.
                .onConflictDoNothing({ target: posts.id })
                .returning({ id: posts.id })
            inserted.push(...added)
        }
        return inserted.flatMap(({ id }) => byId.get(id) ?? [])
    }

    async olderImagePosts(
        rssLink: string,
        page: { afterId?: string; limit: number },
    ): Promise<OlderImagePost[]> {
        const rows = await this.database.current
            .select({
                id: posts.id,
                imageUrl: posts.imageUrl,
                link: posts.link,
                content: posts.content,
            })
            .from(posts)
            .where(
                and(
                    eq(posts.rssLink, rssLink),
                    isNull(posts.discoveredAt),
                    isNotNull(posts.imageUrl),
                    // What a request would leave alone (`requestImageArchive`).
                    notExists(
                        this.database.current
                            .select({ one: sql`1` })
                            .from(imageAssets)
                            .where(
                                and(
                                    eq(
                                        imageAssets.originUrlHash,
                                        sql`encode(sha256(convert_to(${posts.imageUrl}, 'UTF8')), 'hex')`,
                                    ),
                                    ne(imageAssets.status, "pending"),
                                ),
                            ),
                    ),
                    page.afterId === undefined
                        ? undefined
                        : gt(posts.id, page.afterId),
                ),
            )
            .orderBy(asc(posts.id))
            .limit(page.limit)
        return rows.map((row) => ({
            id: row.id,
            imageUrl: row.imageUrl ?? "",
            link: row.link,
            content: row.content ?? "",
        }))
    }
}

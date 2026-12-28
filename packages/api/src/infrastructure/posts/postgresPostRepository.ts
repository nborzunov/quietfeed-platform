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
    or,
    sql,
} from "drizzle-orm"
import {
    leadImageUrl,
    newestFirst,
    Post,
    type PostSummary,
} from "../../domain/posts/post.js"
import type {
    DiscoveryPeriod,
    OlderImagePost,
    PostRepository,
} from "../../domain/posts/postRepository.js"
import { batches } from "../db/batches.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { posts, subscriptions, userPosts } from "../db/schema.js"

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
    }
}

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

    async listByIds(ids: string[]): Promise<Post[]> {
        if (ids.length === 0) return []

        const rows = await this.database.current
            .select()
            .from(posts)
            .where(inArray(posts.id, ids))
        return rows.map(toPost)
    }

    async storedIds(rssLink: string, postIds: string[]): Promise<Set<string>> {
        if (postIds.length === 0) return new Set()
        const rows = await this.database.current
            .select({ id: posts.id })
            .from(posts)
            .where(and(eq(posts.rssLink, rssLink), inArray(posts.id, postIds)))
        return new Set(rows.map((row) => row.id))
    }

    async existingIds(postIds: string[]): Promise<Set<string>> {
        if (postIds.length === 0) return new Set()
        const rows = await this.database.current
            .select({ id: posts.id })
            .from(posts)
            .where(inArray(posts.id, postIds))
        return new Set(rows.map((row) => row.id))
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
                    })),
                )
                .onConflictDoUpdate({
                    target: posts.id,
                    set: {
                        title: sql`excluded.title`,
                        link: sql`excluded.link`,
                        pubDate: sql`excluded.pub_date`,
                        content: sql`excluded.content`,
                        contentSnippet: sql`excluded.content_snippet`,
                        summary: sql`excluded.summary`,
                        imageUrl: sql`coalesce(excluded.image_url, ${posts.imageUrl})`,
                    },
                    // A Post stays with the Source that first stored it: another
                    // Source listing the same id changes nothing. Nor is a Post
                    // that did not change written again.
                    setWhere: sql`${posts.rssLink} = excluded.rss_link and (${posts.title}, ${posts.link}, ${posts.pubDate}, ${posts.content}, ${posts.contentSnippet}, ${posts.summary}, ${posts.imageUrl}) is distinct from (excluded.title, excluded.link, excluded.pub_date, excluded.content, excluded.content_snippet, excluded.summary, coalesce(excluded.image_url, ${posts.imageUrl}))`,
                })
                // A row this statement inserted has no deleting transaction yet.
                .returning({ id: posts.id, inserted: sql<boolean>`xmax = 0` })
            saved.push(...stored)
        }
        const withheld = rows.filter((post) => post.imageWithheld)
        if (withheld.length > 0)
            await this.database.current
                .update(posts)
                .set({ imageUrl: null })
                .where(
                    or(
                        ...withheld.map((post) =>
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

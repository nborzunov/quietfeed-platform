import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { eq } from "drizzle-orm"
import {
    comparePostListEntries,
    isInPostList,
    markAllAsRead,
    POST_LIST_ORDERS,
    POST_PAGE_SIZE,
    postList,
    type PostList,
    type PostListEntry,
    type PostListOrder,
    type PostListScope,
} from "../../domain/posts/postList.js"
import { postgresTestDatabase } from "../../test/support/postgresTestDatabase.js"
import * as schema from "../db/schema.js"
import {
    playbackState,
    type Playback,
} from "../../domain/userPosts/playback.js"
import type { UserPost } from "../../domain/userPosts/userPost.js"
import { PostgresUserPostRepository } from "./postgresUserPostRepository.js"

const { skip, connect } = postgresTestDatabase()
const base = new Date("2026-11-01T00:00:00.000Z")
const hour = 60 * 60 * 1000

/**
 * A user with three Sources (articles without a Kind, videos, and one they
 * unsubscribed from) and Posts that vary in every field a list reads: some
 * undated, some sharing a publication time, titles with `%` and `_`, read and
 * unread, Favorites and Later, discovered before and after a cutoff. Read
 * Posts in no collection have no stored row.
 */
async function seed() {
    const { db, handle } = await connect()
    const run = randomUUID()
    const userId = `pl-${run}`
    const otherId = `pl-other-${run}`
    const links = {
        articles: `https://example.com/${run}/articles.xml`,
        videos: `https://example.com/${run}/videos.xml`,
        gone: `https://example.com/${run}/gone.xml`,
    }
    await db.insert(schema.users).values([
        { id: userId, email: `${userId}@example.com`, createdAt: base },
        { id: otherId, email: `${otherId}@example.com`, createdAt: base },
    ])
    await db.insert(schema.sources).values([
        { rssLink: links.articles, kind: null, lastFetchAt: base },
        { rssLink: links.videos, kind: "video", lastFetchAt: base },
        { rssLink: links.gone, kind: "posts", lastFetchAt: base },
    ])
    await db.insert(schema.subscriptions).values([
        { userId, rssLink: links.articles },
        { userId, rssLink: links.videos },
        { userId, rssLink: links.gone, removedAt: base },
        { userId: otherId, rssLink: links.articles },
    ])
    const cutoff = new Date(base.getTime() + 100 * hour)
    const titles = ["Rust 100% fast", "rust_lang notes", "Go news", "Weekly"]
    const entries: PostListEntry[] = []
    // On both sides of each limit of the Length filter.
    const lengths = [60, undefined, 1199, 1200, 3600, 3601, 9000]
    const playbacks: (Playback | undefined)[] = [
        undefined,
        { position: 0, duration: 100 },
        { position: 1, duration: 100 },
        { position: 89, duration: 100 },
        { position: 90, duration: 100 },
    ]
    const positions = new Map<string, Playback>()
    const sourceOf = [links.articles, links.videos, links.gone]
    for (let index = 0; index < 130; index++) {
        const rssLink = sourceOf[index % 3]!
        const id = `${run}-${String(index).padStart(3, "0")}`
        const publishedAt =
            index % 11 === 0
                ? undefined
                : new Date(base.getTime() + Math.floor(index / 4) * hour)
        const discoveredAt =
            index % 13 === 0
                ? undefined
                : new Date(base.getTime() + (index % 2 ? 50 : 150) * hour)
        const entry: PostListEntry = {
            id,
            rssLink,
            title: `${titles[index % titles.length]} ${index}`,
            ...(rssLink === links.videos ? { kind: "video" as const } : {}),
            ...(rssLink === links.gone ? { kind: "posts" as const } : {}),
            ...(publishedAt ? { publishedAt } : {}),
            ...(discoveredAt ? { discoveredAt } : {}),
            read: index % 3 === 1 && index % 2 === 0,
            ...(index % 5 === 0
                ? { favoriteAt: new Date(base.getTime() + (index % 7) * hour) }
                : {}),
            ...(index % 4 === 0
                ? { laterAt: new Date(base.getTime() + (index % 6) * hour) }
                : {}),
            subscribed: rssLink !== links.gone,
        }
        // Some read Posts are muted.
        if (entry.read && index % 4 === 0) entry.muted = true
        const lengthSeconds = lengths[index % lengths.length]
        if (lengthSeconds) entry.lengthSeconds = lengthSeconds
        // Articles keep no position, though an old row may hold one.
        const playback = playbacks[index % playbacks.length]
        if (playback && storesState(entry)) positions.set(id, playback)
        const progress = playbackState(entry.kind, positions.get(id))
        if (progress) entry.progress = progress
        entries.push(entry)
    }
    await db.insert(schema.posts).values(
        entries.map((entry) => ({
            id: entry.id,
            rssLink: entry.rssLink,
            title: entry.title,
            link: `https://example.com/${entry.id}`,
            pubDate: entry.publishedAt ?? null,
            content: "c",
            contentSnippet: "s",
            summary: "s",
            discoveredAt: entry.discoveredAt ?? null,
            lengthSeconds: entry.lengthSeconds ?? null,
        })),
    )
    // Only states that differ from the default are stored; the rest read as read.
    await db.insert(schema.userPosts).values([
        ...entries.filter(storesState).map((entry) => ({
            userId,
            postId: entry.id,
            rssLink: entry.rssLink,
            readState: entry.read ? "read" : "unread",
            favoriteAt: entry.favoriteAt ?? null,
            laterAt: entry.laterAt ?? null,
            ...(entry.muted ? { mutedAt: base, muteReason: "short" } : {}),
            ...(positions.has(entry.id)
                ? {
                      playbackPosition: positions.get(entry.id)!.position,
                      playbackDuration: positions.get(entry.id)!.duration,
                      playbackUpdatedAt: base,
                  }
                : {}),
        })),
        // Another reader's states never leak into this user's lists.
        ...entries
            .filter((entry) => entry.rssLink === links.articles)
            .map((entry) => ({
                userId: otherId,
                postId: entry.id,
                rssLink: entry.rssLink,
                readState: "unread",
                favoriteAt: base,
                laterAt: base,
            })),
    ])
    return {
        repository: new PostgresUserPostRepository(handle),
        userId,
        links,
        entries,
        cutoff,
    }
}

/** The entry's state differs from the default (read, no Favorite or Later). */
function storesState(entry: PostListEntry): boolean {
    return (
        !entry.read ||
        entry.muted === true ||
        entry.favoriteAt !== undefined ||
        entry.laterAt !== undefined
    )
}

async function allPages(
    repository: PostgresUserPostRepository,
    list: PostList,
): Promise<string[]> {
    const ids: string[] = []
    let cursor: string | undefined
    do {
        const page = await repository.listPage(list, {
            cursor,
            limit: POST_PAGE_SIZE,
        })
        assert.ok(page.items.length <= POST_PAGE_SIZE)
        ids.push(...page.items.map((item) => item.post.id))
        cursor = page.nextCursor ?? undefined
    } while (cursor)
    return ids
}

test(
    "PostgreSQL list pages follow the domain's list rules and order",
    { skip },
    async () => {
        const { repository, userId, links, entries } = await seed()
        const scopes: PostListScope[] = [
            { list: "new" },
            { list: "subscription", rssLink: links.articles },
            { list: "subscription", rssLink: links.videos },
            {
                list: "topic",
                topicId: "t",
                rssLinks: [links.articles, links.gone],
            },
            { list: "topic", topicId: "empty", rssLinks: [] },
            { list: "favorite" },
            { list: "later" },
        ]
        const filterSets = [
            {},
            { kind: "posts" as const },
            { kind: "video" as const },
            { search: "RUST" },
            { search: "100%" },
            { search: "_lang" },
            { favoritesOnly: true },
            { unreadOnly: true },
            { showMuted: true },
            { showMuted: true, search: "RUST" },
            { showMuted: true, favoritesOnly: true },
            { rssLink: links.gone },
            { length: "short" as const },
            { length: "medium" as const },
            { length: "long" as const },
            { progress: "not-started" as const },
            { progress: "in-progress" as const },
            { length: "short" as const, progress: "in-progress" as const },
        ]
        // Ids sort by the database collation; compare membership and the time order.
        for (const scope of scopes)
            for (const filters of filterSets)
                for (const order of POST_LIST_ORDERS) {
                    let list: PostList
                    try {
                        list = postList({ userId, scope, filters, order })
                    } catch {
                        continue // an order another list owns
                    }
                    const expected = entries
                        .filter((entry) => isInPostList(list, entry))
                        .toSorted(comparePostListEntries(list.order))
                    const ids = await allPages(repository, list)
                    const label = JSON.stringify({ scope, filters, order })
                    assert.deepEqual(
                        [...ids].sort(),
                        expected.map((entry) => entry.id).sort(),
                        label,
                    )
                    assert.equal(new Set(ids).size, ids.length, label)
                    assertSortedByTime(list.order, ids, entries, label)
                    assert.equal(
                        await repository.countList(list),
                        expected.length,
                        label,
                    )
                }
    },
)

function assertSortedByTime(
    order: PostListOrder,
    ids: string[],
    entries: PostListEntry[],
    label: string,
) {
    const byId = new Map(entries.map((entry) => [entry.id, entry]))
    const compare = comparePostListEntries(order)
    for (let index = 1; index < ids.length; index++) {
        const previous = byId.get(ids[index - 1]!)!
        const current = byId.get(ids[index]!)!
        // Equal sort times may break ties differently (collation); never out of time order.
        const timeOnly = compare(
            { ...previous, id: "" },
            { ...current, id: "" },
        )
        assert.ok(
            timeOnly <= 0,
            `${label}: ${previous.id} before ${current.id}`,
        )
    }
}

test(
    "PostgreSQL Mark all as read changes exactly the covered Posts, and Undo exactly those",
    { skip },
    async () => {
        const { repository, userId, links, entries, cutoff } = await seed()
        const list = postList({
            userId,
            scope: { list: "subscription", rssLink: links.articles },
            filters: { search: "rust" },
        })
        const marking = markAllAsRead(list, cutoff)
        const expected = entries.filter((entry) => marking.covers(entry))
        assert.ok(expected.length > 0)
        assert.ok(
            entries.some(
                (entry) =>
                    isInPostList(marking.list, entry) && !marking.covers(entry),
            ),
            "the seed has Posts found after the cutoff",
        )
        const changed = await repository.markAllRead(marking, "batch-1")
        assert.deepEqual(
            changed.map((row) => row.postId).sort(),
            expected.map((entry) => entry.id).sort(),
        )
        assert.ok(changed.every((row) => row.readState === "read"))

        // Read again by hand since: no longer part of the batch.
        const [kept] = changed
        await repository.toggle(userId, kept!.postId, "read")
        await repository.setRead(userId, kept!.postId, true)
        assert.deepEqual(await repository.markUnread(userId, "other"), [])
        const restored = await repository.markUnread(userId, "batch-1")
        assert.equal(restored.length, changed.length - 1)
        assert.equal(
            (await repository.find(userId, kept!.postId))?.readState,
            "read",
        )
        assert.deepEqual(await repository.markUnread(userId, "batch-1"), [])
        for (const row of changed.slice(1))
            assert.equal(
                (await repository.find(userId, row.postId))?.readState,
                "unread",
            )

        // Marking again covers what Undo restored; one that changes nothing
        // keeps that batch's Undo.
        const again = await repository.markAllRead(marking, "batch-2")
        assert.equal(again.length, changed.length - 1)
        assert.deepEqual(await repository.markAllRead(marking, "batch-3"), [])
        assert.equal(
            (await repository.markUnread(userId, "batch-2")).length,
            again.length,
        )
    },
)

test(
    "PostgreSQL rows carry the first content image, not the content",
    { skip },
    async () => {
        const { repository, userId, entries, links } = await seed()
        const { db } = await connect()
        const target = entries.find(
            (entry) => entry.rssLink === links.articles,
        )!
        await db
            .update(schema.posts)
            .set({
                content:
                    '<p>x</p><IMG class="a" src="/lead.png?w=1&amp;h=2"><img src="https://example.com/2.png">',
                link: "https://example.com/posts/1",
            })
            .where(eq(schema.posts.id, target.id))
        const page = await repository.listPage(
            postList({
                userId,
                scope: { list: "subscription", rssLink: links.articles },
                filters: { search: target.title },
            }),
            { limit: POST_PAGE_SIZE },
        )
        const row = page.items.find((item) => item.post.id === target.id)
        assert.equal(
            row?.post.leadImageUrl,
            "https://example.com/lead.png?w=1&h=2",
        )
        assert.equal("content" in (row?.post ?? {}), false)
    },
)

test(
    "PostgreSQL opens one of the user's Posts with its content",
    { skip },
    async () => {
        const { repository, userId, entries, links } = await seed()
        const gone = entries.find(
            (entry) => entry.rssLink === links.gone && storesState(entry),
        )!
        const found = await repository.findWithPost(userId, gone.id)
        assert.equal(found?.post.content, "c")
        assert.equal(found?.subscribed, false)
        assert.equal(await repository.findWithPost("nobody", gone.id), null)
        // Found after unsubscribing, with nothing stored: not the reader's.
        const { db } = await connect()
        const unseen = `${gone.id}-unseen`
        await db.insert(schema.posts).values({
            id: unseen,
            rssLink: links.gone,
            title: "Unseen",
            link: "https://example.com/unseen",
            content: "c",
            contentSnippet: "s",
            summary: "s",
            discoveredAt: new Date(base.getTime() + hour),
        })
        assert.equal(await repository.findWithPost(userId, unseen), null)
        assert.equal(await repository.find(userId, unseen), null)
        assert.equal(await repository.toggle(userId, unseen, "favorite"), null)
        // A followed Source's Post with nothing stored opens in the default state.
        const plain = entries.find(
            (entry) => entry.rssLink === links.videos && !storesState(entry),
        )!
        const opened = await repository.findWithPost(userId, plain.id)
        assert.equal(opened?.userPost.readState, "read")
        assert.equal(opened?.subscribed, true)
    },
)

test(
    "PostgreSQL saves playback atomically, lists it on the row and keeps it across read changes",
    { skip },
    async () => {
        const { repository, userId, entries, links } = await seed()
        const video = entries.find(
            (entry) => entry.rssLink === links.videos && !entry.read,
        )!
        const at = new Date("2026-11-29T10:00:00.000Z")
        const record = (position: number) => (current: UserPost) =>
            current.recordPlayback({ position, duration: 1000 }, at, "video")

        const unfinished = await repository.savePlayback(
            userId,
            video.id,
            record(300),
        )
        assert.equal(unfinished?.readState, "unread")
        assert.deepEqual(unfinished?.playback, {
            position: 300,
            duration: 1000,
            updatedAt: at,
        })
        const page = await repository.listPage(
            postList({
                userId,
                scope: { list: "subscription", rssLink: links.videos },
                filters: { search: video.title },
            }),
            { limit: POST_PAGE_SIZE },
        )
        assert.equal(
            page.items.find((item) => item.post.id === video.id)?.userPost
                .playback?.position,
            300,
        )

        const finished = await repository.savePlayback(
            userId,
            video.id,
            record(950),
        )
        assert.equal(finished?.readState, "read")
        const unread = await repository.toggle(userId, video.id, "read")
        assert.equal(unread?.readState, "unread")
        assert.equal(unread?.playback?.position, 950)
        assert.equal(
            await repository.savePlayback("nobody", video.id, record(1)),
            null,
        )
    },
)

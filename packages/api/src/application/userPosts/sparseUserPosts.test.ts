import assert from "node:assert/strict"
import { test } from "node:test"
import type { EventPayloads } from "../../domain/events/payloads.js"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { MissingUserPost, UserPost } from "../../domain/userPosts/userPost.js"
import { User } from "../../domain/users/user.js"
import { MemoryEventBus } from "../../infrastructure/events/memoryEventBus.js"
import { fetchedItems } from "../../test/support/fetchedItems.js"
import { memoryRepositories } from "../../test/support/memoryRepositories.js"
import type { FeedFetcher } from "../feeds/feedFetcher.js"
import {
    listPosts,
    markListRead,
    markPostsUnread,
    openPost,
} from "../posts/postLists.js"
import { refreshSource } from "../sources/refreshSource.js"
import { subscribeToSource } from "../subscriptions/subscribeToSource.js"
import { unsubscribeFromSource } from "../subscriptions/unsubscribeFromSource.js"
import { saveUserPostPlayback } from "./saveUserPostPlayback.js"
import { toggleCollection } from "./toggleCollection.js"
import { toggleUserPostRead } from "./toggleUserPostRead.js"

/*
 * Per-user Post state is stored only when it differs from the default (read,
 * in no collection, no playback). Readers notice nothing: these scenarios run
 * the reader's use cases and check what they see and what is stored.
 */

const rssLink = "https://www.youtube.com/feeds/videos.xml?channel_id=c"
const now = new Date("2026-12-08T12:00:00Z")
const hour = 60 * 60 * 1000

function post(id: string, hoursAgo: number, discoveredAt?: Date): Post {
    return new Post({
        id,
        rssLink,
        title: `Title ${id}`,
        link: `https://www.youtube.com/watch?v=${id}`,
        publishedAt: new Date(now.getTime() - hoursAgo * hour),
        content: `<p>${id}</p>`,
        contentSnippet: "",
        summary: "",
        ...(discoveredAt ? { discoveredAt } : {}),
    })
}

function fetched(posts: Post[]): FeedFetcher {
    return {
        fetch: async () => ({
            title: "Channel",
            kind: "video",
            fetchedAt: now,
            items: fetchedItems(posts),
        }),
    }
}

/** A Source with 120 older Posts that nobody has state for yet. */
function world() {
    const history = Array.from({ length: 120 }, (_, index) =>
        post(`old-${String(index).padStart(3, "0")}`, 10 + index, now),
    )
    const store = memoryRepositories(
        {
            sources: [
                new Source({
                    rssLink,
                    title: "Channel",
                    kind: "video",
                    lastFetchAt: now,
                }),
            ],
            posts: history,
            users: ["ada", "grace"].map(
                (id) =>
                    new User({
                        id,
                        email: `${id}@example.com`,
                        createdAt: now,
                    }),
            ),
        },
        () => now,
    )
    const events = new MemoryEventBus<EventPayloads>()
    const deps = {
        ...store,
        events,
        now: () => now,
        sourceLinks: { resolve: async () => rssLink },
    }
    return { store, deps, history }
}

const subscribe = (deps: ReturnType<typeof world>["deps"], userId: string) =>
    subscribeToSource({ userId, rawRssLink: rssLink }, deps)

const subscriptionList = (
    deps: ReturnType<typeof world>["deps"],
    userId: string,
    options: { cursor?: string; unreadOnly?: boolean } = {},
) =>
    listPosts(
        {
            userId,
            scope: { list: "subscription", rssLink },
            filters: { unreadOnly: options.unreadOnly ?? false },
            page: { limit: 50, cursor: options.cursor },
        },
        deps,
    )

test("subscribing writes no per-user rows, and every Post the Source has shows as read", async () => {
    const { store, deps, history } = world()
    await subscribe(deps, "ada")

    assert.deepEqual(
        await store.userPosts.listByUserAndLink("ada", rssLink),
        [],
    )
    const first = await subscriptionList(deps, "ada")
    assert.equal(first.first?.count, history.length)
    assert.equal(first.items.length, 50)
    assert.ok(first.items.every((item) => item.read))
    assert.equal(first.items[0]?.postId, "old-000")
    const second = await subscriptionList(deps, "ada", {
        cursor: first.nextCursor!,
    })
    assert.equal(second.items[0]?.postId, "old-050")
    assert.equal(await store.userPosts.countUnreadTotal("ada"), 0)
    const unread = await subscriptionList(deps, "ada", { unreadOnly: true })
    assert.deepEqual(unread.items, [])
    const fresh = await listPosts(
        { userId: "ada", scope: { list: "new" }, page: { limit: 50 } },
        deps,
    )
    assert.deepEqual(fresh.items, [])
})

test("a newly found Post becomes unread for every subscriber and reaches the new-Post hook in the same transaction", async () => {
    const { store, deps } = world()
    await subscribe(deps, "ada")
    await subscribe(deps, "grace")
    const recorded: UserPost[] = []
    const crawl = {
        ...deps,
        feeds: fetched([post("old-000", 10), post("new", 1)]),
        newPosts: {
            async record(created: readonly UserPost[]) {
                // Still inside the crawl transaction: the Post and its rows are visible.
                assert.ok(
                    (await store.posts.storedIds(rssLink, ["new"])).has("new"),
                )
                recorded.push(...created)
                return { discovered: [], records: [] }
            },
            async announce() {},
        },
    }
    await refreshSource(
        rssLink,
        crawl,
        "manual",
        new Date(now.getTime() + hour),
    )

    assert.deepEqual(
        recorded.map((row) => [row.userId, row.postId, row.readState]).sort(),
        [
            ["ada", "new", "unread"],
            ["grace", "new", "unread"],
        ],
    )
    for (const userId of ["ada", "grace"]) {
        assert.deepEqual(
            (await store.userPosts.listByUserAndLink(userId, rssLink)).map(
                (row) => [row.postId, row.readState],
            ),
            [["new", "unread"]],
            `${userId} gets only the new Post, unread`,
        )
        assert.equal(await store.userPosts.countUnreadTotal(userId), 1)
    }
})

test("a crawl that sees an older Post again never makes it unread", async () => {
    const { store, deps } = world()
    await subscribe(deps, "ada")
    const crawl = { ...deps, feeds: fetched([post("old-000", 10)]) }
    await refreshSource(
        rssLink,
        crawl,
        "manual",
        new Date(now.getTime() + hour),
    )
    assert.equal(
        (await store.userPosts.find("ada", "old-000"))?.readState,
        "read",
    )
    assert.deepEqual(
        await store.userPosts.listByUserAndLink("ada", rssLink),
        [],
    )
})

test("marking a read Post unread, Favorites, Later and playback start from the default and stored rows end at it", async () => {
    const { store, deps } = world()
    await subscribe(deps, "ada")

    const unread = await toggleUserPostRead(
        { userId: "ada", postId: "old-005" },
        deps,
    )
    assert.equal(unread.readState, "unread")
    assert.equal(await store.userPosts.countUnreadTotal("ada"), 1)
    const read = await toggleUserPostRead(
        { userId: "ada", postId: "old-005", read: true },
        deps,
    )
    assert.equal(read.readState, "read")
    assert.deepEqual(
        await store.userPosts.listByUserAndLink("ada", rssLink),
        [],
    )

    // Setting the default state again writes nothing.
    await toggleUserPostRead(
        { userId: "ada", postId: "old-006", read: true },
        deps,
    )
    assert.deepEqual(
        await store.userPosts.listByUserAndLink("ada", rssLink),
        [],
    )

    const favorite = await toggleCollection(
        { userId: "ada", postId: "old-007", collection: "favorite" },
        deps,
    )
    assert.ok(favorite.favoriteAt)
    assert.equal(favorite.readState, "read")
    const later = await toggleCollection(
        { userId: "ada", postId: "old-008", collection: "later" },
        deps,
    )
    assert.ok(later.laterAt)
    const favorites = await listPosts(
        { userId: "ada", scope: { list: "favorite" }, page: { limit: 50 } },
        deps,
    )
    assert.deepEqual(
        favorites.items.map((item) => item.postId),
        ["old-007"],
    )

    const { userPost, finished } = await saveUserPostPlayback(
        { userId: "ada", postId: "old-009", position: 120, duration: 600 },
        deps,
    )
    assert.equal(finished, false)
    assert.equal(userPost.readState, "read")
    assert.equal(userPost.playback?.position, 120)
    const opened = await openPost({ userId: "ada", postId: "old-009" }, deps)
    assert.equal(opened.playback?.position, 120)

    await toggleCollection(
        { userId: "ada", postId: "old-007", collection: "favorite" },
        deps,
    )
    await toggleCollection(
        { userId: "ada", postId: "old-008", collection: "later" },
        deps,
    )
    assert.deepEqual(
        (await store.userPosts.listByUserAndLink("ada", rssLink)).map(
            (row) => row.postId,
        ),
        ["old-009"],
        "only the Post with playback keeps a row",
    )
})

test("Mark all as read and its Undo work unchanged", async () => {
    const { store, deps } = world()
    await subscribe(deps, "ada")
    const crawl = {
        ...deps,
        feeds: fetched([post("new-1", 1), post("new-2", 2)]),
    }
    await refreshSource(
        rssLink,
        crawl,
        "manual",
        new Date(now.getTime() + hour),
    )
    const first = await subscriptionList(deps, "ada", { unreadOnly: true })
    assert.equal(first.items.length, 2)

    const { batchId, count } = await markListRead(
        {
            userId: "ada",
            scope: { list: "subscription", rssLink },
            filters: { unreadOnly: true },
            foundBefore: first.first!.foundBefore,
        },
        deps,
    )
    assert.equal(count, 2)
    assert.equal(await store.userPosts.countUnreadTotal("ada"), 0)
    assert.deepEqual(await markPostsUnread({ userId: "ada", batchId }, deps), {
        count: 2,
    })
    assert.equal(await store.userPosts.countUnreadTotal("ada"), 2)
})

test("Favorites and Later from an unsubscribed Source stay visible and openable", async () => {
    const { deps } = world()
    await subscribe(deps, "ada")
    await toggleCollection(
        { userId: "ada", postId: "old-001", collection: "favorite" },
        deps,
    )
    await toggleCollection(
        { userId: "ada", postId: "old-002", collection: "later" },
        deps,
    )
    await unsubscribeFromSource({ userId: "ada", rawRssLink: rssLink }, deps)

    for (const list of ["favorite", "later"] as const) {
        const page = await listPosts(
            { userId: "ada", scope: { list }, page: { limit: 50 } },
            deps,
        )
        assert.equal(page.items.length, 1, list)
        assert.equal(page.items[0]?.subscribed, false, list)
    }
    const opened = await openPost({ userId: "ada", postId: "old-001" }, deps)
    assert.equal(opened.subscribed, false)
    // A Post the reader had before unsubscribing still opens and changes.
    const history = await openPost({ userId: "ada", postId: "old-050" }, deps)
    assert.equal(history.read, true)
})

test("Posts found while unsubscribed are read after resubscribing and not the reader's before it", async () => {
    const { store, deps } = world()
    await subscribe(deps, "ada")
    await toggleUserPostRead({ userId: "ada", postId: "old-003" }, deps)
    await unsubscribeFromSource({ userId: "ada", rawRssLink: rssLink }, deps)

    const later = new Date(now.getTime() + 2 * hour)
    await store.posts.saveAll([post("while-away", 0, later)])
    await assert.rejects(
        openPost({ userId: "ada", postId: "while-away" }, deps),
        MissingUserPost,
    )
    await assert.rejects(
        toggleCollection(
            { userId: "ada", postId: "while-away", collection: "favorite" },
            deps,
        ),
        MissingUserPost,
    )
    await assert.rejects(
        openPost({ userId: "grace", postId: "old-000" }, deps),
        MissingUserPost,
    )

    await subscribe(deps, "ada")
    assert.equal(
        (await openPost({ userId: "ada", postId: "while-away" }, deps)).read,
        true,
    )
    // Resubscribing keeps earlier states (ADR 0001).
    assert.equal(
        (await store.userPosts.find("ada", "old-003"))?.readState,
        "unread",
    )
    assert.equal(await store.userPosts.countUnreadTotal("ada"), 1)
})

test("a stored state that equals the default reads exactly like no state", () => {
    const stored = new UserPost({
        userId: "ada",
        postId: "p",
        rssLink,
        readState: "read",
    })
    assert.equal(stored.isDefault, true)
    assert.deepEqual(
        UserPost.byDefault({ userId: "ada", postId: "p", rssLink }),
        stored,
    )
    assert.equal(stored.toggleRead().isDefault, false)
    assert.equal(stored.toggleCollection("later", now).isDefault, false)
    assert.equal(
        stored.recordPlayback({ position: 1, duration: 10 }, now, "video")
            .isDefault,
        false,
    )
})

test("only the latest Mark all as read keeps rows for its Undo", async () => {
    const { store, deps } = world()
    await subscribe(deps, "ada")
    const markAll = async () => {
        const first = await listPosts(
            { userId: "ada", scope: { list: "new" }, page: { limit: 50 } },
            deps,
        )
        return markListRead(
            {
                userId: "ada",
                scope: { list: "new" },
                foundBefore: first.first!.foundBefore,
            },
            deps,
        )
    }
    await toggleUserPostRead({ userId: "ada", postId: "old-001" }, deps)
    const earlier = await markAll()
    await toggleUserPostRead({ userId: "ada", postId: "old-002" }, deps)
    const latest = await markAll()
    assert.deepEqual(
        (await store.userPosts.listByUserAndLink("ada", rssLink)).map(
            (row) => row.postId,
        ),
        ["old-002"],
    )
    assert.deepEqual(
        await markPostsUnread(
            { userId: "ada", batchId: earlier.batchId },
            deps,
        ),
        { count: 0 },
    )
    assert.deepEqual(
        await markPostsUnread({ userId: "ada", batchId: latest.batchId }, deps),
        { count: 1 },
    )
})

test("a Post another Source stored first stays there: no unread row, no new-Post signal, not in this Source's Posts", async () => {
    const { store, deps } = world()
    const tagFeed = "https://example.com/tag.xml"
    await store.sources.save(
        new Source({ rssLink: tagFeed, title: "Tag", lastFetchAt: now }),
    )
    await store.subscriptions.create(
        new Subscription({ userId: "grace", rssLink: tagFeed }),
    )
    const shared = new Post({ ...post("old-000", 10), rssLink: tagFeed })
    const fresh = new Post({ ...post("tag-new", 1), rssLink: tagFeed })
    const signalled: string[] = []
    const crawl = {
        ...deps,
        feeds: fetched([shared, fresh]),
        newPosts: {
            async record(created: readonly UserPost[]) {
                signalled.push(...created.map((row) => row.postId))
                return { discovered: [], records: [] }
            },
            async announce() {},
        },
    }
    const at = (hours: number) => new Date(now.getTime() + hours * hour)

    const posts = await refreshSource(tagFeed, crawl, "automatic", at(1))
    assert.deepEqual(
        posts.map((item) => item.id),
        ["tag-new"],
    )
    assert.deepEqual(
        (await store.userPosts.listByUserAndLink("grace", tagFeed)).map(
            (row) => row.postId,
        ),
        ["tag-new"],
    )
    assert.equal(
        (await store.posts.listByIds(["old-000"]))[0]?.rssLink,
        rssLink,
    )

    // Crawling again finds nothing new, so the Source backs off.
    await refreshSource(tagFeed, crawl, "automatic", at(30))
    assert.equal(
        (await store.sources.findByLink(tagFeed))?.refresh.state.emptyCount,
        1,
    )
    assert.equal(await store.userPosts.countUnreadTotal("grace"), 1)
    assert.deepEqual(signalled, ["tag-new"])
})

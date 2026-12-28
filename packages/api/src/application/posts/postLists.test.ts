import assert from "node:assert/strict"
import { test } from "node:test"
import type { EventPayloads } from "../../domain/events/payloads.js"
import { InvalidPageCursor } from "../../domain/pagination.js"
import { CannotMarkListRead } from "../../domain/posts/postList.js"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import {
    NotSubscribed,
    Subscription,
} from "../../domain/subscriptions/subscription.js"
import { TopicNotFound } from "../../domain/topics/topicTree.js"
import { MissingUserPost, UserPost } from "../../domain/userPosts/userPost.js"
import { MemoryEventBus } from "../../infrastructure/events/memoryEventBus.js"
import { testStorage } from "../../test/support/testStorage.js"
import { testUser } from "../../test/support/testUser.js"
import {
    listPosts,
    markListRead,
    markPostsUnread,
    openPost,
    reachListEnd,
} from "./postLists.js"
import { featuresOff } from "../../test/support/featuresOff.js"

const articles = "https://example.com/articles.xml"
const videos = "https://example.com/videos.xml"
const gone = "https://example.com/gone.xml"
const now = new Date("2026-11-28T12:00:00Z")
const hour = 60 * 60 * 1000

function post(
    id: string,
    rssLink: string,
    hoursAgo: number,
    discovered?: Date,
) {
    return new Post({
        id,
        rssLink,
        title: `Title ${id}`,
        link: `https://example.com/${id}`,
        publishedAt: new Date(now.getTime() - hoursAgo * hour),
        content: `<p>Content ${id}</p>`,
        contentSnippet: `Snippet ${id}`,
        summary: "",
        discoveredAt: discovered,
    })
}

async function world(extraPosts = 0) {
    const posts = [
        post("a1", articles, 1),
        post("a2", articles, 2),
        post("v1", videos, 3),
        post("g1", gone, 4),
        ...Array.from({ length: extraPosts }, (_, index) =>
            post(`x${String(index).padStart(3, "0")}`, articles, 10 + index),
        ),
    ]
    const events = new MemoryEventBus<EventPayloads>()
    const repositories = await testStorage({
        users: [testUser("ada")],
        sources: [
            new Source({
                rssLink: articles,
                title: "Articles",
                kind: "posts",
                lastFetchAt: now,
            }),
            new Source({
                rssLink: videos,
                title: "Videos",
                kind: "video",
                lastFetchAt: now,
            }),
            new Source({
                rssLink: gone,
                title: "Gone",
                kind: "posts",
                lastFetchAt: now,
            }),
        ],
        posts,
        subscriptions: [
            new Subscription({ userId: "ada", rssLink: articles }),
            new Subscription({ userId: "ada", rssLink: videos }),
            new Subscription({ userId: "ada", rssLink: gone, removedAt: now }),
        ],
        userPosts: posts.map(
            (item) =>
                new UserPost({
                    userId: "ada",
                    postId: item.id,
                    rssLink: item.rssLink,
                    readState: item.id === "a2" ? "read" : "unread",
                    ...(item.id === "g1" ? { laterAt: now } : {}),
                }),
        ),
    })
    return {
        deps: { ...featuresOff, ...repositories, events, now: () => now },
        events,
    }
}

test("New posts pages unread Posts of active Subscriptions, newest first, without content", async () => {
    const { deps } = await world()
    const page = await listPosts(
        { userId: "ada", scope: { list: "new" }, page: { limit: 50 } },
        deps,
    )
    assert.deepEqual(
        page.items.map((item) => item.postId),
        ["a1", "v1"],
    )
    assert.equal("content" in page.items[0]!, false)
    assert.equal(page.items[1]?.kind, "video")
    assert.equal(page.items[1]?.sourceTitle, "Videos")
    assert.equal(page.first?.count, 2)
    assert.equal(page.first?.listCount, 2)
    assert.ok(page.first?.foundBefore instanceof Date)
    assert.equal(page.nextCursor, null)
})

test("pages follow the cursor and only the first page counts", async () => {
    const { deps } = await world(60)
    const first = await listPosts(
        {
            userId: "ada",
            scope: { list: "subscription", rssLink: articles },
            page: { limit: 50 },
        },
        deps,
    )
    assert.equal(first.items.length, 50)
    assert.equal(first.first?.count, 62)
    assert.ok(first.nextCursor)
    const second = await listPosts(
        {
            userId: "ada",
            scope: { list: "subscription", rssLink: articles },
            page: { limit: 50, cursor: first.nextCursor },
        },
        deps,
    )
    assert.equal(second.items.length, 12)
    assert.equal(second.first, undefined)
    assert.equal(second.nextCursor, null)
    const ids = [...first.items, ...second.items].map((item) => item.postId)
    assert.equal(new Set(ids).size, 62, "no Post twice")
    await assert.rejects(
        listPosts(
            {
                userId: "ada",
                scope: { list: "new" },
                page: { limit: 50, cursor: "not-a-cursor" },
            },
            deps,
        ),
        InvalidPageCursor,
    )
})

test("filters narrow a list and the first page counts both", async () => {
    const { deps } = await world()
    const page = await listPosts(
        {
            userId: "ada",
            scope: { list: "new" },
            filters: { kind: "posts", search: "a1" },
            page: { limit: 50 },
        },
        deps,
    )
    assert.deepEqual(
        page.items.map((item) => item.postId),
        ["a1"],
    )
    assert.equal(page.first?.count, 1)
    assert.equal(page.first?.listCount, 2)
    const oldest = await listPosts(
        {
            userId: "ada",
            scope: { list: "new" },
            order: "oldest",
            page: { limit: 50 },
        },
        deps,
    )
    assert.deepEqual(
        oldest.items.map((item) => item.postId),
        ["v1", "a1"],
    )
})

test("a Subscription list needs an active Subscription; Later keeps unfollowed Posts", async () => {
    const { deps } = await world()
    await assert.rejects(
        listPosts(
            {
                userId: "ada",
                scope: { list: "subscription", rssLink: gone },
                page: { limit: 50 },
            },
            deps,
        ),
        NotSubscribed,
    )
    const later = await listPosts(
        { userId: "ada", scope: { list: "later" }, page: { limit: 50 } },
        deps,
    )
    assert.deepEqual(
        later.items.map((item) => item.postId),
        ["g1"],
    )
    assert.equal(later.items[0]?.subscribed, false)
})

test("opening a Post loads its content", async () => {
    const { deps } = await world()
    const opened = await openPost({ userId: "ada", postId: "a1" }, deps)
    assert.equal(opened.content, "<p>Content a1</p>")
    assert.equal(opened.read, false)
    await assert.rejects(
        openPost({ userId: "bob", postId: "a1" }, deps),
        MissingUserPost,
    )
})

test("Mark all as read marks the filtered list found before it loaded, and Undo restores exactly those", async () => {
    const { deps, events } = await world()
    const fresh = post("a3", articles, 0, new Date(now.getTime() + 1))
    await deps.posts.saveAll([fresh])
    await deps.userPosts.addMissing([
        new UserPost({
            userId: "ada",
            postId: "a3",
            rssLink: articles,
            readState: "unread",
        }),
    ])

    const marked = await markListRead(
        {
            userId: "ada",
            scope: { list: "new" },
            filters: { kind: "posts" },
            foundBefore: now,
        },
        deps,
    )
    assert.equal(marked.count, 1)
    assert.equal((await deps.userPosts.find("ada", "a1"))?.readState, "read")
    assert.equal((await deps.userPosts.find("ada", "a3"))?.readState, "unread")
    assert.equal((await deps.userPosts.find("ada", "v1"))?.readState, "unread")
    assert.deepEqual(
        events.published.map((event) => event.name),
        ["userPosts.readChanged", "unread.changed"],
    )
    assert.deepEqual(events.published[0]?.payload, {
        userId: "ada",
        read: true,
        rssLinks: [articles],
        count: 1,
    })
    assert.deepEqual(events.published[1]?.payload, {
        userId: "ada",
        kind: "posts",
        unreadTotal: 2,
        sources: [{ rssLink: articles, unreadCount: 1 }],
    })

    const undone = await markPostsUnread(
        { userId: "ada", batchId: marked.batchId },
        deps,
    )
    assert.equal(undone.count, 1)
    assert.equal((await deps.userPosts.find("ada", "a1"))?.readState, "unread")
    assert.equal(
        (
            await markPostsUnread(
                { userId: "ada", batchId: marked.batchId },
                deps,
            )
        ).count,
        0,
        "an Undo applies once",
    )
    assert.equal(
        (await deps.userPosts.find("ada", "a2"))?.readState,
        "read",
        "a Post read before stays read",
    )
})

test("Mark all as read works for a Subscription, never for a collection, and publishes nothing when nothing changed", async () => {
    const { deps, events } = await world()
    const marked = await markListRead(
        {
            userId: "ada",
            scope: { list: "subscription", rssLink: videos },
            foundBefore: now,
        },
        deps,
    )
    assert.equal(marked.count, 1)
    const again = await markListRead(
        {
            userId: "ada",
            scope: { list: "subscription", rssLink: videos },
            foundBefore: now,
        },
        deps,
    )
    assert.equal(again.count, 0)
    assert.equal(events.published.length, 2)
    await assert.rejects(
        markListRead(
            { userId: "ada", scope: { list: "later" }, foundBefore: now },
            deps,
        ),
        CannotMarkListRead,
    )
})

test("a row without a feed image shows the first image of its content", async () => {
    const { deps } = await world()
    await deps.posts.saveAll([
        new Post({
            id: "pic",
            rssLink: articles,
            title: "Picture",
            link: "https://example.com/posts/pic",
            publishedAt: now,
            content:
                '<p>Hi</p><img alt="" src="/media/lead.png"><img src="https://example.com/second.png">',
            contentSnippet: "",
            summary: "",
        }),
    ])
    await deps.userPosts.addMissing([
        new UserPost({
            userId: "ada",
            postId: "pic",
            rssLink: articles,
            readState: "unread",
        }),
    ])
    const page = await listPosts(
        { userId: "ada", scope: { list: "new" }, page: { limit: 50 } },
        deps,
    )
    assert.equal(
        page.items.find((item) => item.postId === "pic")?.imageUrl,
        "https://example.com/media/lead.png",
    )
})

test("Undo leaves a Post the reader changed since Mark all as read", async () => {
    const { deps } = await world()
    const marked = await markListRead(
        { userId: "ada", scope: { list: "new" }, foundBefore: now },
        deps,
    )
    assert.equal(marked.count, 2)
    // Read again by hand (unread, then read): no longer the batch's.
    await deps.userPosts.toggle("ada", "a1", "read")
    await deps.userPosts.toggle("ada", "a1", "read")
    const undone = await markPostsUnread(
        { userId: "ada", batchId: marked.batchId },
        deps,
    )
    assert.equal(undone.count, 1)
    assert.equal((await deps.userPosts.find("ada", "a1"))?.readState, "read")
    assert.equal((await deps.userPosts.find("ada", "v1"))?.readState, "unread")
})

test("a Topic lists the Posts of every Subscription under it, read ones too; Mark all as read covers its unread ones", async () => {
    const { deps } = await world()
    const tree = await deps.topics.load("ada")
    const next = tree
        .createTopic({ id: "tech", name: "Tech" })
        .createTopic({ id: "code", name: "Code", parentId: "tech" })
        .moveSubscription(articles, { parentId: "code" })
    await deps.topics.save(tree, next)
    const page = await listPosts(
        {
            userId: "ada",
            scope: { list: "topic", topicId: "tech" },
            page: { limit: 50 },
        },
        deps,
    )
    assert.deepEqual(
        page.items.map((item) => item.postId),
        ["a1", "a2"],
    )
    const unread = await listPosts(
        {
            userId: "ada",
            scope: { list: "topic", topicId: "tech" },
            filters: { unreadOnly: true },
            page: { limit: 50 },
        },
        deps,
    )
    assert.deepEqual(
        unread.items.map((item) => item.postId),
        ["a1"],
    )
    const marked = await markListRead(
        {
            userId: "ada",
            scope: { list: "topic", topicId: "tech" },
            foundBefore: now,
        },
        deps,
    )
    assert.equal(marked.count, 1)
    const newPosts = await listPosts(
        { userId: "ada", scope: { list: "new" }, page: { limit: 50 } },
        deps,
    )
    assert.deepEqual(
        newPosts.items.map((item) => item.postId),
        ["v1"],
    )
    await assert.rejects(
        listPosts(
            {
                userId: "ada",
                scope: { list: "topic", topicId: "missing" },
                page: { limit: 50 },
            },
            deps,
        ),
        TopicNotFound,
    )
})

test("a list at its end continues from its end cursor with Posts stored after it since", async () => {
    const { deps } = await world()
    const first = await listPosts(
        {
            userId: "ada",
            scope: { list: "subscription", rssLink: articles },
            page: { limit: 50 },
        },
        deps,
    )
    assert.equal(first.nextCursor, null)
    assert.ok(first.endCursor)
    // An older Post arrives (read, no per-user row) while the reader waits at the end.
    await deps.posts.addOlder([post("a0", articles, 30)])

    const more = await listPosts(
        {
            userId: "ada",
            scope: { list: "subscription", rssLink: articles },
            page: { limit: 50, cursor: first.endCursor! },
        },
        deps,
    )
    assert.deepEqual(
        more.items.map((item) => item.postId),
        ["a0"],
    )
    const none = await listPosts(
        {
            userId: "ada",
            scope: { list: "subscription", rssLink: articles },
            page: { limit: 50, cursor: more.endCursor! },
        },
        deps,
    )
    assert.deepEqual(none.items, [])
    assert.equal(none.endCursor, more.endCursor)
})

test("reaching the end of a list hurries the Sources it covers, and only a subscriber's", async () => {
    const { deps } = await world()
    const hurried: string[][] = []
    const olderPosts = {
        async hurry(rssLinks: readonly string[]) {
            hurried.push([...rssLinks])
            return rssLinks.filter((link) => link !== videos)
        },
    }
    const tree = await deps.topics.load("ada")
    await deps.topics.save(
        tree,
        tree
            .createTopic({ id: "tech", name: "Tech" })
            .moveSubscription(articles, { parentId: "tech" })
            .moveSubscription(videos, { parentId: "tech" }),
    )

    assert.deepEqual(
        await reachListEnd(
            {
                userId: "ada",
                scope: { list: "subscription", rssLink: articles },
            },
            { ...deps, olderPosts },
        ),
        [articles],
    )
    assert.deepEqual(
        await reachListEnd(
            { userId: "ada", scope: { list: "topic", topicId: "tech" } },
            { ...deps, olderPosts },
        ),
        [articles],
    )
    assert.deepEqual(hurried, [[articles], [articles, videos]])
    await assert.rejects(
        reachListEnd(
            { userId: "ada", scope: { list: "subscription", rssLink: gone } },
            { ...deps, olderPosts },
        ),
        NotSubscribed,
    )
    assert.equal(hurried.length, 2)
})

test("an opened Post says when it is a short social Post", async () => {
    const opened = async (rssLink: string) => {
        const store = await testStorage({
            users: [testUser("ada")],
            sources: [new Source({ rssLink, lastFetchAt: new Date(0) })],
            posts: [
                new Post({
                    id: "p",
                    rssLink,
                    title: "Hello",
                    link: "https://example.com/p",
                    content: "<p>Hello</p>",
                    contentSnippet: "",
                    summary: "",
                }),
            ],
            userPosts: [
                new UserPost({
                    userId: "ada",
                    postId: "p",
                    rssLink,
                    readState: "read",
                }),
            ],
        })
        return openPost(
            { userId: "ada", postId: "p" },
            { ...featuresOff, ...store },
        )
    }
    assert.equal(
        (await opened("https://bsky.app/profile/did:plc:abc")).short,
        true,
    )
    assert.equal((await opened("https://example.com/feed")).short, undefined)
})

test("a list row says when it is a short social Post", async () => {
    const short = "https://bsky.app/profile/did:plc:abc"
    const links = [short, "https://example.com/feed"]
    const store = await testStorage({
        users: [testUser("ada")],
        sources: links.map(
            (rssLink) => new Source({ rssLink, lastFetchAt: new Date(0) }),
        ),
        posts: links.map(
            (rssLink) =>
                new Post({
                    id: rssLink,
                    rssLink,
                    title: "Hello",
                    link: "https://example.com/p",
                    content: "<p>Hello</p>",
                    contentSnippet: "",
                    summary: "",
                }),
        ),
        userPosts: links.map(
            (rssLink) =>
                new UserPost({
                    userId: "ada",
                    postId: rssLink,
                    rssLink,
                    readState: "unread",
                }),
        ),
        subscriptions: links.map(
            (rssLink) => new Subscription({ userId: "ada", rssLink }),
        ),
    })
    const { items } = await listPosts(
        { userId: "ada", scope: { list: "new" }, page: { limit: 10 } },
        { ...featuresOff, ...store },
    )
    assert.deepEqual(
        new Map(items.map((item) => [item.rssLink, item.short])),
        new Map([
            [short, true],
            [links[1]!, undefined],
        ]),
    )
})

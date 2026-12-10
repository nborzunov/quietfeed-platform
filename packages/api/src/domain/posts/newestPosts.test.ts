import assert from "node:assert/strict"
import { test } from "node:test"
import { Post } from "./post.js"
import { crawlPosts, newestPosts } from "./newestPosts.js"

const rssLink = "https://example.com/feed"
const now = new Date("2026-12-10T10:00:00Z")

function post(id: string, publishedAt?: Date): Post {
    return new Post({
        id,
        rssLink,
        title: id,
        link: `https://example.com/${id}`,
        ...(publishedAt ? { publishedAt } : {}),
        content: "",
        contentSnippet: "",
        summary: "",
    })
}

/** `count` dated items, newest first: item `n` is `n` hours old. */
function newestFirst(count: number): Post[] {
    return Array.from({ length: count }, (_, n) =>
        post(`p${n}`, new Date(now.getTime() - (n + 1) * 3_600_000)),
    )
}

const ids = (posts: readonly Post[]) => posts.map((post) => post.id)

test("a feed with 1,005 dated items keeps its 1,000 newest", () => {
    const feed = newestFirst(1_005)

    const kept = newestPosts(feed, 1_000)

    assert.deepEqual(ids(kept), ids(feed.slice(0, 1_000)))
})

test("a feed that lists the oldest first keeps its newest, and a new item at the end is kept", () => {
    const feed = newestFirst(1_005).reverse()

    const kept = newestPosts(feed, 1_000)
    assert.deepEqual(new Set(ids(kept)), new Set(ids(newestFirst(1_000))))

    const fresh = post("fresh", now)
    const next = newestPosts([...feed, fresh], 1_000)
    assert.ok(ids(next).includes("fresh"))
    assert.ok(!ids(next).includes("p999"))
})

test("one new item on top keeps it, and the items the cap left out stay out", () => {
    const feed = newestFirst(1_005)
    const first = new Set(ids(newestPosts(feed, 1_000)))

    const second = newestPosts([post("fresh", now), ...feed], 1_000)

    const added = ids(second).filter((id) => !first.has(id))
    assert.deepEqual(added, ["fresh"])
    for (const id of ["p1000", "p1001", "p1002", "p1003", "p1004"])
        assert.ok(!ids(second).includes(id))
})

test("undated items come after the dated ones, in their feed order", () => {
    const old = post("old", new Date(now.getTime() - 86_400_000))
    const recent = post("recent", new Date(now.getTime() - 3_600_000))
    const feed = [post("u1"), old, post("u2"), recent, post("u3")]

    assert.deepEqual(ids(newestPosts(feed, 10)), [
        "u1",
        "old",
        "u2",
        "recent",
        "u3",
    ])
    assert.deepEqual(
        new Set(ids(newestPosts(feed, 4))),
        new Set(["recent", "old", "u1", "u2"]),
    )
})

test("a feed with no dates keeps its first items in feed order", () => {
    const feed = Array.from({ length: 1_005 }, (_, n) => post(`u${n}`))

    assert.deepEqual(ids(newestPosts(feed, 1_000)), ids(feed.slice(0, 1_000)))
    assert.deepEqual(
        ids(newestPosts(feed, 1_000)),
        ids(newestPosts([...feed], 1_000)),
    )
})

test("dated items published at the same moment keep their feed order", () => {
    const at = new Date(now.getTime() - 3_600_000)
    const feed = [post("a", at), post("b", at), post("c", at)]

    assert.deepEqual(ids(newestPosts(feed, 2)), ["a", "b"])
})

test("kept Posts come back in feed order, and a feed under the cap keeps everything", () => {
    const feed = newestFirst(5).reverse()

    assert.deepEqual(ids(newestPosts(feed, 1_000)), ids(feed))
    assert.deepEqual(ids(newestPosts(feed, 2)), ["p1", "p0"])
    assert.deepEqual(newestPosts(feed, 0), [])
})

test("an item the feed lists twice counts once against the cap", () => {
    const feed = newestFirst(5)
    const repeated = [feed[0]!, feed[0]!, ...feed.slice(1)]

    assert.deepEqual(
        new Set(ids(newestPosts(repeated, 4))),
        new Set(["p0", "p1", "p2", "p3"]),
    )
})

test("a crawl never takes a Post it has not stored that is no newer than the Source's cap-th newest stored Post", () => {
    const feed = newestFirst(5)
    // The Source holds Posts down to p3, its cap-th newest; p4 was left out by an earlier crawl.
    const floor = feed[3]!.publishedAt!
    const stored = new Set(["p1", "p2", "p3"])
    const undated = post("undated")

    assert.deepEqual(
        ids(crawlPosts([...feed.slice(1), undated], 5, { stored, floor })),
        ["p1", "p2", "p3", "undated"],
    )
    const tied = post("tied", floor)
    assert.deepEqual(ids(crawlPosts([feed[0]!, tied], 4, { stored, floor })), [
        "p0",
    ])
    assert.deepEqual(
        ids(crawlPosts(feed, 4, { stored })),
        ids(feed.slice(0, 4)),
    )
})

test("an item the feed lists twice comes back once, as its first copy", () => {
    const [a, b, c] = newestFirst(3)
    const late = post("p0", new Date(now.getTime() - 1_000 * 3_600_000))

    assert.deepEqual(newestPosts([a!, late, b!], 10), [a!, b!])
    assert.deepEqual(newestPosts([a!, a!, b!, c!], 2), [a!, b!])
})

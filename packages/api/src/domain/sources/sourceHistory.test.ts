import assert from "node:assert/strict"
import { test } from "node:test"
import { Post } from "../posts/post.js"
import {
    DEFAULT_OLDER_POSTS_CAP,
    InvalidSourceHistory,
    OLDER_POSTS_RETRY_AFTER_MS,
    SourceHistory,
} from "./sourceHistory.js"

const rssLink = "https://www.youtube.com/feeds/videos.xml?channel_id=UC1"
const startedAt = new Date("2026-12-08T10:00:00Z")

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

function older(count: number, from = 0): Post[] {
    return Array.from({ length: count }, (_, index) =>
        post(
            `v${from + index}`,
            new Date(startedAt.getTime() - (from + index + 1) * 60_000),
        ),
    )
}

test("only a Source's first Subscription starts loading its older Posts", () => {
    const first = SourceHistory.startOnSubscribe({
        rssLink,
        subscribedBefore: false,
        now: startedAt,
    })
    assert.equal(first?.state, "loading")
    assert.equal(first?.pages, 0)
    assert.equal(first?.loaded, 0)
    assert.equal(first?.cursor, undefined)
    assert.equal(
        SourceHistory.startOnSubscribe({
            rssLink,
            subscribedBefore: true,
            now: startedAt,
        }),
        undefined,
    )
})

test("a page advances the cursor and counts its Posts", () => {
    const history = SourceHistory.start(rssLink, startedAt)
    const { history: next, posts } = history.takePage(
        older(50),
        "cursor-2",
        DEFAULT_OLDER_POSTS_CAP,
        startedAt,
    )
    assert.equal(posts.length, 50)
    assert.equal(next.state, "loading")
    assert.equal(next.cursor, "cursor-2")
    assert.equal(next.pages, 1)
    assert.equal(next.loaded, 50)
})

test("the last page completes the load", () => {
    const history = SourceHistory.start(rssLink, startedAt)
    const { history: done } = history.takePage(
        older(7),
        undefined,
        DEFAULT_OLDER_POSTS_CAP,
        startedAt,
    )
    assert.equal(done.state, "complete")
    assert.equal(done.isLoading, false)
    assert.equal(done.loaded, 7)
})

test("the cap stops the load part-way through a page", () => {
    let history = SourceHistory.start(rssLink, startedAt)
    ;({ history } = history.takePage(older(50), "c1", 80, startedAt))
    const { history: capped, posts } = history.takePage(
        older(50, 50),
        "c2",
        80,
        startedAt,
    )
    assert.deepEqual(
        posts.map((entry) => entry.id),
        older(30, 50).map((entry) => entry.id),
    )
    assert.equal(capped.state, "capped")
    assert.equal(capped.loaded, 80)
})

test("reaching the cap on the very last Post completes rather than caps", () => {
    const history = SourceHistory.start(rssLink, startedAt)
    const { history: done } = history.takePage(
        older(10),
        undefined,
        10,
        startedAt,
    )
    assert.equal(done.state, "complete")
})

test("Posts published after the load started are left to polling, so they still notify", () => {
    const history = SourceHistory.start(rssLink, startedAt)
    const fresh = post("fresh", new Date(startedAt.getTime() + 1))
    const undated = post("undated")
    const { history: next, posts } = history.takePage(
        [fresh, ...older(2), undated],
        "c1",
        DEFAULT_OLDER_POSTS_CAP,
        startedAt,
    )
    assert.deepEqual(
        posts.map((entry) => entry.id),
        ["v0", "v1", "undated"],
    )
    assert.equal(next.loaded, 3)
})

test("a failed load keeps what it loaded and stops", () => {
    let history = SourceHistory.start(rssLink, startedAt)
    ;({ history } = history.takePage(older(50), "c1", 1000, startedAt))
    const failed = history.fail("quota exceeded", startedAt)
    assert.equal(failed.state, "failed")
    assert.equal(failed.loaded, 50)
    assert.equal(failed.error, "quota exceeded")
    assert.equal(failed.isLoading, false)
})

test("a load cannot have a negative count or a non-positive cap", () => {
    assert.throws(
        () =>
            new SourceHistory({
                rssLink,
                state: "loading",
                pages: 0,
                loaded: -1,
                startedAt,
                updatedAt: startedAt,
            }),
        InvalidSourceHistory,
    )
    assert.throws(
        () =>
            SourceHistory.start(rssLink, startedAt).takePage(
                [],
                undefined,
                0,
                startedAt,
            ),
        InvalidSourceHistory,
    )
})

test("a load owns only its own page jobs, not those of an earlier load of the Source", () => {
    const startedAt = new Date("2026-12-08T10:00:00Z")
    const history = SourceHistory.start("https://example.com/feed", startedAt)

    assert.equal(history.load, startedAt.getTime())
    assert.equal(history.owns(startedAt.getTime()), true)
    assert.equal(history.owns(startedAt.getTime() - 60_000), false)
})

test("a failed load is due for its retry a day after it failed", () => {
    let history = SourceHistory.start(rssLink, startedAt)
    ;({ history } = history.takePage(older(50), "c1", 1000, startedAt))
    const failedAt = new Date(startedAt.getTime() + 3_600_000)
    const failed = history.fail("quota exceeded", failedAt)

    assert.equal(failed.failedAt, failedAt.getTime())
    assert.equal(
        failed.retryDue(
            new Date(failedAt.getTime() + OLDER_POSTS_RETRY_AFTER_MS - 1),
        ),
        false,
    )
    assert.equal(
        failed.retryDue(
            new Date(failedAt.getTime() + OLDER_POSTS_RETRY_AFTER_MS),
        ),
        true,
    )
    assert.equal(history.failedAt, undefined)
    assert.equal(history.retryDue(new Date(8.64e15)), false)
})

test("a retry resumes from the stored cursor and clears the failure once a page stores", () => {
    let history = SourceHistory.start(rssLink, startedAt)
    ;({ history } = history.takePage(older(50), "c1", 1000, startedAt))
    const failed = history.fail("quota exceeded", startedAt)
    assert.equal(failed.cursor, "c1")

    const retried = new Date(startedAt.getTime() + OLDER_POSTS_RETRY_AFTER_MS)
    const { history: resumed, posts } = failed.takePage(
        older(50, 50),
        "c2",
        1000,
        retried,
    )
    assert.equal(posts.length, 50)
    assert.equal(resumed.state, "loading")
    assert.equal(resumed.cursor, "c2")
    assert.equal(resumed.loaded, 100)
    assert.equal(resumed.pages, 2)
    assert.equal(resumed.error, undefined)
    assert.equal(resumed.startedAt, startedAt)
})

test("a retry that fails again waits another day", () => {
    let history = SourceHistory.start(rssLink, startedAt)
    ;({ history } = history.takePage(older(50), "c1", 1000, startedAt))
    const failed = history.fail("quota exceeded", startedAt)
    const again = new Date(startedAt.getTime() + OLDER_POSTS_RETRY_AFTER_MS)

    const refailed = failed.fail("still exceeded", again)

    assert.equal(refailed.state, "failed")
    assert.equal(refailed.cursor, "c1")
    assert.equal(refailed.loaded, 50)
    assert.equal(refailed.error, "still exceeded")
    assert.equal(refailed.failedAt, again.getTime())
    assert.equal(refailed.retryDue(again), false)
})

test("a page job belongs to the load as it stands: its pages while loading, its retry once failed", () => {
    const history = SourceHistory.start(rssLink, startedAt)
    const load = startedAt.getTime()
    assert.equal(history.ownsPage({ load }), true)
    assert.equal(history.ownsPage({ load, retryOf: load }), false)
    assert.equal(history.ownsPage({ load: load - 60_000 }), false)

    const failedAt = new Date(startedAt.getTime() + 60_000)
    const failed = history.fail("quota exceeded", failedAt)
    // The page job that failed, and a retry of an earlier failure, are done.
    assert.equal(failed.ownsPage({ load }), false)
    assert.equal(failed.ownsPage({ load, retryOf: load }), false)
    assert.equal(failed.ownsPage({ load, retryOf: failedAt.getTime() }), true)

    const { history: complete } = failed.takePage(
        older(1),
        undefined,
        1000,
        failedAt,
    )
    assert.equal(complete.state, "complete")
    assert.equal(complete.ownsPage({ load }), false)
    assert.equal(
        complete.ownsPage({ load, retryOf: failedAt.getTime() }),
        false,
    )
    assert.throws(() => complete.fail("late", failedAt), InvalidSourceHistory)
})

test("a cursor the reader cannot read is never retried: the retry starts again from the newest page", () => {
    let history = SourceHistory.start(rssLink, startedAt)
    ;({ history } = history.takePage(older(50), "c1", 60, startedAt))
    const failed = history.failFromStart("cursor unreadable", startedAt)

    assert.equal(failed.state, "failed")
    assert.equal(failed.cursor, undefined)
    assert.equal(failed.loaded, 0)
    // Page numbers go on, so the retry's jobs never reuse a finished page's id.
    assert.equal(failed.pages, 1)
    const retried = new Date(startedAt.getTime() + OLDER_POSTS_RETRY_AFTER_MS)
    assert.equal(failed.retryDue(retried), true)
    // Meeting the same 50 Posts again counts them once against the cap.
    const { history: again } = failed.takePage(older(50), "c1", 60, retried)
    assert.equal(again.loaded, 50)
    assert.equal(again.state, "loading")
})

test("a page that lists the oldest first keeps its newest Posts, as a crawl of the same feed does", () => {
    const history = SourceHistory.start(rssLink, startedAt)
    const feed = older(1_005).reverse()
    const { history: capped, posts } = history.takePage(
        feed,
        undefined,
        1_000,
        startedAt,
    )
    assert.deepEqual(
        new Set(posts.map((entry) => entry.id)),
        new Set(older(1_000).map((entry) => entry.id)),
    )
    assert.equal(capped.state, "capped")
    assert.equal(capped.loaded, 1_000)
})

test("a page that lists a Post twice counts it once against the cap", () => {
    const history = SourceHistory.start(rssLink, startedAt)
    const [a, b] = older(2)
    const { history: done, posts } = history.takePage(
        [a!, a!, b!],
        undefined,
        2,
        startedAt,
    )
    assert.deepEqual(posts, [a!, b!])
    assert.equal(done.loaded, 2)
    assert.equal(done.state, "complete")
})

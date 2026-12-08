import assert from "node:assert/strict"
import { test } from "node:test"
import { Post } from "../posts/post.js"
import {
    DEFAULT_OLDER_POSTS_CAP,
    InvalidSourceHistory,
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
    assert.throws(
        () => failed.takePage(older(1), undefined, 1000, startedAt),
        InvalidSourceHistory,
    )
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

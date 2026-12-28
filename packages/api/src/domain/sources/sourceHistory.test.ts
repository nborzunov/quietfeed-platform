import assert from "node:assert/strict"
import { test } from "node:test"
import { Post } from "../posts/post.js"
import {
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
    const { history: done } = history.takePage(older(7), undefined, startedAt)
    assert.equal(done.state, "complete")
    assert.equal(done.isLoading, false)
    assert.equal(done.loaded, 7)
})

test("a load keeps every older Post, page by page, with no count limit, until there is no next page", () => {
    let history = SourceHistory.start(rssLink, startedAt)
    for (let page = 0; page < 24; page++) {
        const taken = history.takePage(
            older(50, page * 50),
            `c${page + 1}`,
            startedAt,
        )
        assert.equal(taken.posts.length, 50)
        history = taken.history
        assert.equal(history.state, "loading")
    }
    const { history: done, posts } = history.takePage(
        older(50, 1_200),
        undefined,
        startedAt,
    )
    assert.equal(posts.length, 50)
    assert.equal(done.state, "complete")
    assert.equal(done.loaded, 1_250)
    assert.equal(done.pages, 25)
})

test("Posts published after the load started are left to polling, so they still notify", () => {
    const history = SourceHistory.start(rssLink, startedAt)
    const fresh = post("fresh", new Date(startedAt.getTime() + 1))
    const undated = post("undated")
    const { history: next, posts } = history.takePage(
        [fresh, ...older(2), undated],
        "c1",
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
    ;({ history } = history.takePage(older(50), "c1", startedAt))
    const failed = history.fail("quota exceeded", startedAt)
    assert.equal(failed.state, "failed")
    assert.equal(failed.loaded, 50)
    assert.equal(failed.error, "quota exceeded")
    assert.equal(failed.isLoading, false)
})

test("a load cannot have a negative count", () => {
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
    ;({ history } = history.takePage(older(50), "c1", startedAt))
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
    ;({ history } = history.takePage(older(50), "c1", startedAt))
    const failed = history.fail("quota exceeded", startedAt)
    assert.equal(failed.cursor, "c1")

    const retried = new Date(startedAt.getTime() + OLDER_POSTS_RETRY_AFTER_MS)
    const { history: resumed, posts } = failed.takePage(
        older(50, 50),
        "c2",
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
    ;({ history } = history.takePage(older(50), "c1", startedAt))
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

    const { history: complete } = failed.takePage(older(1), undefined, failedAt)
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
    ;({ history } = history.takePage(older(50), "c1", startedAt))
    const failed = history.failFromStart("cursor unreadable", startedAt)

    assert.equal(failed.state, "failed")
    assert.equal(failed.cursor, undefined)
    assert.equal(failed.loaded, 0)
    // Page numbers go on, so the retry's jobs never reuse a finished page's id.
    assert.equal(failed.pages, 1)
    const retried = new Date(startedAt.getTime() + OLDER_POSTS_RETRY_AFTER_MS)
    assert.equal(failed.retryDue(retried), true)
    // Meeting the same 50 Posts again counts them once.
    const { history: again } = failed.takePage(older(50), "c1", retried)
    assert.equal(again.loaded, 50)
    assert.equal(again.state, "loading")
})

type Page = { posts: Post[]; next: string }

/** Takes pages until the load ends or none is left; `repeated` as the last page said. */
function takeAll(history: SourceHistory, pages: Page[]) {
    let taken = 0
    let repeated = false
    for (const { posts, next } of pages) {
        if (!history.isLoading) break
        ;({ history, repeated } = history.takePage(posts, next, startedAt))
        taken++
    }
    return { history, repeated, taken }
}

/** `lead` pages of their own, then `length` pages over and over. */
function cycle(lead: number, length: number, count: number): Page[] {
    return Array.from({ length: count }, (_, index) => {
        const page = index < lead ? index : lead + ((index - lead) % length)
        return { posts: older(5, page * 5), next: `c${index + 1}` }
    })
}

test("a load whose pages go round in a loop completes, wherever the loop begins and however long it is (#82)", () => {
    for (const lead of [0, 1, 2, 3, 7, 20])
        for (const length of [1, 2, 3, 5, 16]) {
            const { history, repeated, taken } = takeAll(
                SourceHistory.start(rssLink, startedAt),
                cycle(lead, length, 200),
            )
            const label = `${lead} pages, then a loop of ${length}`
            assert.equal(history.state, "complete", label)
            assert.equal(repeated, true, label)
            assert.equal(history.cursor, undefined, label)
            assert.equal(history.checkpoint, undefined, label)
            assert.ok(taken > lead + length, label)
            assert.ok(taken <= 3 * (lead + length), `${label}: ${taken}`)
        }
})

test("the page that ends a loop adds no Posts and is not counted as loaded", () => {
    const first = SourceHistory.start(rssLink, startedAt).takePage(
        older(5),
        "c1",
        startedAt,
    )
    assert.equal(first.repeated, false)
    const second = first.history.takePage(older(5), "c2", startedAt)
    assert.equal(second.repeated, true)
    assert.deepEqual(second.posts, [])
    assert.equal(second.history.loaded, 5)
})

test("the same Posts in another order are the same page; one other Post makes it another", () => {
    const { history } = SourceHistory.start(rssLink, startedAt).takePage(
        older(5),
        "c1",
        startedAt,
    )
    const take = (posts: Post[]) => history.takePage(posts, "c2", startedAt)
    assert.equal(take(older(5).toReversed()).repeated, true)
    assert.equal(take(older(5, 1)).repeated, false)
    assert.equal(take(older(4)).repeated, false)
})

test("a page is compared as the provider gave it: Posts left to polling count too", () => {
    const fresh = (id: string) => post(id, new Date(startedAt.getTime() + 1))
    const { history } = SourceHistory.start(rssLink, startedAt).takePage(
        [fresh("a")],
        "c1",
        startedAt,
    )
    const other = history.takePage([fresh("b")], "c2", startedAt)
    assert.deepEqual(other.posts, [])
    assert.equal(other.repeated, false)
    assert.equal(history.takePage([fresh("a")], "c2", startedAt).repeated, true)
})

test("empty pages never count as a repeat, and do not hide a loop around them", () => {
    const empty = Array.from({ length: 50 }, (_, index) => ({
        posts: [],
        next: `e${index}`,
    }))
    const idle = takeAll(SourceHistory.start(rssLink, startedAt), empty)
    assert.equal(idle.history.state, "loading")
    assert.equal(idle.taken, 50)

    const mixed = cycle(0, 2, 40).flatMap((page) => [
        page,
        { posts: [], next: `${page.next}-empty` },
    ])
    const looped = takeAll(SourceHistory.start(rssLink, startedAt), mixed)
    assert.equal(looped.history.state, "complete")
    assert.equal(looped.repeated, true)
})

test("a last page that repeats an earlier one is the provider's end, not a loop", () => {
    const { history } = SourceHistory.start(rssLink, startedAt).takePage(
        older(5),
        "c1",
        startedAt,
    )
    const last = history.takePage(older(5), undefined, startedAt)
    assert.equal(last.history.state, "complete")
    assert.equal(last.repeated, false)
})

test("a restart from the newest page reads the same pages again without ending as a loop", () => {
    const pages = cycle(20, 1, 20)
    const { history } = takeAll(SourceHistory.start(rssLink, startedAt), pages)
    const failed = history.failFromStart("cursor unreadable", startedAt)
    assert.equal(failed.checkpoint, undefined)

    let again = failed
    for (const { posts, next } of pages)
        ({ history: again } = again.takePage(posts, next, startedAt))
    assert.equal(again.state, "loading")
    assert.equal(again.loaded, 100)
})

test("a retry after a failure may meet the last stored page again: Posts published meanwhile moved it", () => {
    const { history } = SourceHistory.start(rssLink, startedAt).takePage(
        older(5),
        "offset-5",
        startedAt,
    )
    const failed = history.fail("quota exceeded", startedAt)
    // Five new Posts: offset 5 now holds what offset 0 did.
    const retried = failed.takePage(older(5), "offset-10", startedAt)
    assert.equal(retried.repeated, false)
    assert.equal(retried.history.state, "loading")
    // A real loop is still caught after the retry.
    const { history: done } = retried.history.takePage(
        older(5),
        "offset-15",
        startedAt,
    )
    assert.equal(done.state, "complete")
})

test("a load already under way without a checkpoint carries on and is checked from there", () => {
    const history = new SourceHistory({
        rssLink,
        state: "loading",
        cursor: "c37",
        pages: 37,
        loaded: 185,
        startedAt,
        updatedAt: startedAt,
    })
    const { history: done, taken } = takeAll(history, cycle(3, 2, 40))
    assert.equal(done.state, "complete")
    assert.ok(taken > 5)
})

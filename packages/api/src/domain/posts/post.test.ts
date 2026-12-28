import assert from "node:assert/strict"
import { test } from "node:test"
import { newestFirst, parsePublicationDate, Post } from "./post.js"

test("feed publication texts become timestamps; unreadable ones have no date", () => {
    const cases: [string, string | undefined][] = [
        ["Tue, 10 Jun 2003 04:00:00 GMT", "2003-06-10T04:00:00.000Z"],
        ["Mon, 9 Sep 2024 14:00:00 +0200", "2024-09-09T12:00:00.000Z"],
        ["Sat, 01 Jun 2024 10:00:00 EDT", "2024-06-01T14:00:00.000Z"],
        ["Saturday, 01-Jun-24 10:00:00 GMT", "2024-06-01T10:00:00.000Z"],
        ["Sat, 01 Jun 2024 10:00:00 +0000 (UTC)", "2024-06-01T10:00:00.000Z"],
        ["2024-06-01T10:00:00.123+02:00", "2024-06-01T08:00:00.123Z"],
        ["  2024-06-01  ", "2024-06-01T00:00:00.000Z"],
        ["", undefined],
        ["   ", undefined],
        ["not a date", undefined],
    ]
    for (const [text, expected] of cases)
        assert.equal(parsePublicationDate(text)?.toISOString(), expected, text)
})

test("newest first puts undated Posts last and breaks ties by id", () => {
    const post = (id: string, publishedAt?: string) =>
        new Post({
            id,
            rssLink: "https://example.com/feed.xml",
            title: id,
            link: `https://example.com/${id}`,
            publishedAt: publishedAt ? new Date(publishedAt) : undefined,
            content: "",
            contentSnippet: "",
            summary: "",
        })
    const ordered = newestFirst([
        post("undated"),
        post("b", "2024-06-01T00:00:00Z"),
        post("a", "2024-06-01T00:00:00Z"),
        post("newer", "2024-07-01T00:00:00Z"),
    ])
    assert.deepEqual(
        ordered.map((item) => item.id),
        ["newer", "a", "b", "undated"],
    )
})

test("a broken date of 1 MB is refused at once", () => {
    for (const text of [`x${"(".repeat(1e6)}`, `x${" ".repeat(1e6)}y`]) {
        const started = performance.now()
        assert.equal(parsePublicationDate(text), undefined)
        const took = performance.now() - started
        assert.ok(took < 3_000, `${Math.round(took)} ms`)
    }
})

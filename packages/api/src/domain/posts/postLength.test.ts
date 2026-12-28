import assert from "node:assert/strict"
import { test } from "node:test"
import { Post } from "./post.js"
import {
    isoLength,
    podcastLength,
    readingLength,
    withReadingLengths,
} from "./postLength.js"

test("a podcast's duration is read in each of the forms feeds use", () => {
    const seconds: [string, number | undefined][] = [
        ["01:02:03", 3723],
        ["1:02:03", 3723],
        [" 62:03 ", 3723],
        ["3723", 3723],
        ["3723.6", 3724],
        ["00:00:00", undefined],
        ["0", undefined],
        ["", undefined],
        ["about an hour", undefined],
        ["1:2:3:4", undefined],
        ["-5", undefined],
        ["999999", undefined],
    ]
    for (const [text, expected] of seconds)
        assert.equal(podcastLength(text), expected, text)
})

test("YouTube's durations are read; a live video has none yet", () => {
    assert.equal(isoLength("PT1H2M3S"), 3723)
    assert.equal(isoLength("PT45S"), 45)
    assert.equal(isoLength("P1DT5M"), 86_700)
    for (const none of ["P0D", "PT0S", "", "soon"])
        assert.equal(isoLength(none), undefined, none)
})

test("an article takes a minute per 230 words, or 500 characters without spaces", () => {
    assert.equal(readingLength(`<p>${"word ".repeat(460)}</p>`), 120)
    assert.equal(readingLength("橋".repeat(1000)), 120)
    assert.equal(readingLength("<img src='a.png'>"), undefined)
})

test("a summary has no length; a short Post among whole articles has one", () => {
    const post = (id: string, words: number, rssLink = "https://a.example/") =>
        new Post({
            id,
            rssLink,
            title: "",
            link: "",
            content: "word ".repeat(words),
            contentSnippet: "",
            summary: "",
        })
    const lengths = (posts: Post[], kind?: "posts" | "podcast") =>
        withReadingLengths(posts, kind).map((entry) => entry.lengthSeconds)
    assert.deepEqual(
        lengths([post("a", 23), post("b", 460), post("c", 460)]),
        [6, 120, 120],
    )
    assert.deepEqual(lengths([post("a", 23), post("b", 46)]), [
        undefined,
        undefined,
    ])
    // A social Post is whole, however short.
    assert.deepEqual(
        lengths([post("a", 23, "https://bsky.app/profile/did:plc:x")]),
        [6],
    )
    assert.deepEqual(lengths([post("a", 460)], "podcast"), [undefined])
})

test("a Post that links to a YouTube video has the video's length, or none", () => {
    const post = (lengthSeconds?: number) =>
        new Post({
            id: "a",
            rssLink: "https://blog.example/feed",
            title: "",
            link: "https://www.youtube.com/watch?v=aaaaaaaaaaa",
            content: "word ".repeat(460),
            contentSnippet: "",
            summary: "",
            lengthSeconds,
        })
    const lengths = [post(3600), post()].map(
        (entry) => withReadingLengths([entry], "posts")[0]!.lengthSeconds,
    )
    assert.deepEqual(lengths, [3600, undefined])
})

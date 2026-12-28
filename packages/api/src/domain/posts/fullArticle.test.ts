import assert from "node:assert/strict"
import { test } from "node:test"
import {
    canHaveArticle,
    isSummaryOnly,
    replacesSummary,
} from "./fullArticle.js"

const text = (length: number) => ({
    content: `<p>${"word ".repeat(length / 5)}</p>`,
    summary: "",
})
const post = (over: object = {}) => ({
    ...text(200),
    rssLink: "https://news.example/feed",
    link: "https://news.example/a",
    ...over,
})

test("a Source is summary-only when most recent Posts are short", () => {
    const of = (...lengths: number[]) => isSummaryOnly(lengths.map(text))
    assert.equal(of(100, 200, 700), true)
    assert.equal(of(...Array(9).fill(150), 3000), true)
    assert.equal(of(100, 3000, 4000), false)
    assert.equal(of(), false)
    // Loaded articles were short in the feed.
    assert.equal(
        isSummaryOnly([{ ...text(5000), article: "ready" }, text(100)]),
        true,
    )
})

test("a comic with no more than a picture is whole as it is", () => {
    const comic = {
        content: '<img src="https://a.example/1.png">',
        summary: "",
    }
    assert.equal(isSummaryOnly([comic, comic]), false)
    assert.equal(canHaveArticle(post(comic), "posts"), false)
})

test("only short Posts of feeds that link to a page of their own have an article to load", () => {
    assert.equal(canHaveArticle(post(), "posts"), true)
    for (const [other, kind] of [
        [post(), "podcast"],
        [post(), "video"],
        [post(text(2000)), "posts"],
        [post({ rssLink: "https://bsky.app/profile/did:plc:x" }), "posts"],
        [post({ link: "https://www.youtube.com/watch?v=abc" }), "posts"],
        [post({ link: "" }), "posts"],
        [post({ link: "javascript:alert(1)" }), "posts"],
    ] as const)
        assert.equal(canHaveArticle(other, kind), false, JSON.stringify(other))
})

test("a page replaces the summary only when clearly longer and about the Post", () => {
    const summary = { ...text(200), title: "Bridges that sing" }
    const page = (length: number, title = "Bridges that sing | News") => ({
        title,
        content: text(length).content,
    })
    assert.equal(replacesSummary(summary, page(2000)), true)
    assert.equal(replacesSummary(summary, page(500)), false)
    assert.equal(replacesSummary(summary, page(2000, "Your privacy")), false)
    assert.equal(
        replacesSummary({ ...text(900), title: "" }, page(1300)),
        false,
    )
    const japanese = { ...text(100), title: "歌う橋の秘密" }
    assert.equal(replacesSummary(japanese, page(2000, "歌う橋の秘密")), true)
    assert.equal(replacesSummary(japanese, page(2000, "同意のお願い")), false)
})

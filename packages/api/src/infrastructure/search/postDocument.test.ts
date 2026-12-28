import assert from "node:assert/strict"
import { test } from "node:test"
import { Post } from "../../domain/posts/post.js"
import { postDocument, searchableText } from "./postDocument.js"

test("HTML becomes the text a reader sees", () => {
    for (const [html, text] of [
        ["<p>One</p><p>two\n  three</p>", "One two three"],
        ["Fish &amp; chips &#8212; caf&eacute;", "Fish & chips — café"],
        ["a<script>var x = '<p>no</p>'</script>b", "a b"],
        ["a<STYLE type='text/css'>p > b {}</STYLE >b", "a b"],
        ["a<!-- <b>hidden</b> -->b", "a b"],
        ['<img alt="1 > 0" src=x onerror="alert(1)">after', "after"],
        ["2 < 3 and <3", "2 < 3 and <3"],
        [
            "Written about &lt;img onerror&gt; itself",
            "Written about <img onerror> itself",
        ],
        ["cut off <a href='x", "cut off <a href='x"],
        ["before<script>never closed", "before"],
        ["İİİİ<script>no</script><b>yes</b>", "İİİİ yes"],
        ["plain\ttext", "plain text"],
        ["", ""],
    ])
        assert.equal(searchableText(html!), text, html)
})

test("broken markup of any size is read in one pass", () => {
    for (const part of ["<a", '<a "', "<!--", "<a '\"", "<script", "<style>"]) {
        const started = performance.now()
        searchableText(part.repeat(300_000))
        assert.ok(performance.now() - started < 1_000, part)
    }
})

const post = (changes: Partial<ConstructorParameters<typeof Post>[0]>) =>
    postDocument(
        new Post({
            id: "a",
            rssLink: "https://a.example/feed",
            title: "Title",
            link: "https://a.example/a",
            content: "<p>Content</p>",
            contentSnippet: "Snippet",
            summary: "<b>Summary</b>",
            ...changes,
        }),
    )

test("the text is the content, else the summary, else the snippet", () => {
    assert.equal(post({}).content, "Content")
    assert.equal(post({ content: "<img src=x>" }).content, "Summary")
    assert.equal(post({ content: "", summary: " " }).content, "Snippet")
})

test("an undated Post sorts as the oldest", () => {
    assert.equal(post({}).sortAt, "1970-01-01T00:00:00.000Z")
    assert.equal(
        post({ publishedAt: new Date("2026-12-24T10:00:00Z") }).sortAt,
        "2026-12-24T10:00:00.000Z",
    )
})

test("the characters that mark matches never come from a Post", () => {
    const { title, content } = post({
        title: "A\uE000B\uE001",
        content: "C\uE000D &#xE001;",
    })
    assert.equal(title, "AB")
    assert.equal(content, "CD")
})

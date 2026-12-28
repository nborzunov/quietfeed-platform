import assert from "node:assert/strict"
import { test } from "node:test"
import {
    archivableImageUrl,
    imageUses,
    inlineImageUrls,
    MAX_INLINE_IMAGES,
    postImageOrigins,
    replaceInlineImages,
    sourceImageOrigins,
} from "./imageOrigins.js"

test("only absolute http(s) URLs without credentials are archivable", () => {
    assert.equal(
        archivableImageUrl(" https://e.com/a.png#frag "),
        "https://e.com/a.png",
    )
    assert.equal(
        archivableImageUrl("/img/a.png", "https://e.com/post/1"),
        "https://e.com/img/a.png",
    )
    assert.equal(
        archivableImageUrl("https://e.com/a.png", "not a url"),
        "https://e.com/a.png",
    )
    for (const value of [
        undefined,
        "",
        "data:image/png;base64,AAAA",
        "javascript:alert(1)",
        "file:///etc/passwd",
        "ftp://e.com/a.png",
        "https://user:pass@e.com/a.png",
        "relative.png",
        `https://e.com/${"a".repeat(2100)}`,
    ]) {
        assert.equal(archivableImageUrl(value), undefined, String(value))
    }
})

test("inline images are found in quoted, unquoted and entity-encoded src attributes", () => {
    const html = `
        <p>Intro</p>
        <img alt="a > b" src="https://e.com/1.png?x=1&amp;y=2">
        <IMG SRC='/2.jpg' width=10>
        <img data-src="https://e.com/lazy.png" src=https://e.com/3.gif />
        <img src="data:image/png;base64,AAAA">
        <img alt=" src=https://evil.example/x.png ">
        <img src="https://e.com/1.png?x=1&y=2">
    `
    assert.deepEqual(inlineImageUrls(html, "https://e.com/post"), [
        "https://e.com/1.png?x=1&y=2",
        "https://e.com/2.jpg",
        "https://e.com/3.gif",
    ])
})

test("mapped inline images are rewritten and their srcset dropped; others are untouched", () => {
    const html =
        '<p>x</p><img class="a" src="https://e.com/1.png?a=1&amp;b=2" srcset="https://e.com/1@2x.png 2x" alt="one">' +
        "<img src='https://e.com/keep.png'>" +
        "<img src=/rel.png>"
    const archived = new Map([
        ["https://e.com/1.png?a=1&b=2", "https://cdn.test/images/aa/1.webp"],
        ["https://e.com/rel.png", 'https://cdn.test/x"y.webp'],
    ])
    assert.equal(
        replaceInlineImages(html, "https://e.com/p", (url) =>
            archived.get(url),
        ),
        '<p>x</p><img class="a" src="https://cdn.test/images/aa/1.webp"  alt="one">' +
            "<img src='https://e.com/keep.png'>" +
            '<img src="https://cdn.test/x&quot;y.webp">',
    )
    assert.equal(
        replaceInlineImages(html, undefined, () => undefined),
        html,
    )
})

test("a Post's images are its own image then inline images, de-duplicated and capped", () => {
    const content = Array.from(
        { length: MAX_INLINE_IMAGES + 5 },
        (_, index) => `<img src="/i/${index}.png">`,
    ).join("")
    const origins = postImageOrigins({
        imageUrl: "https://e.com/i/0.png",
        link: "https://e.com/post",
        content,
    })
    assert.equal(origins[0], "https://e.com/i/0.png")
    assert.equal(origins.length, MAX_INLINE_IMAGES)
    assert.deepEqual(sourceImageOrigins({ imageUrl: "https://e.com/s.png" }), [
        "https://e.com/s.png",
    ])
    assert.deepEqual(sourceImageOrigins({}), [])
})

test("each image URL knows its uses: own images are artwork, images in text are inline (#80)", () => {
    const uses = imageUses({
        sources: [{ imageUrl: "https://e.com/logo.png" }, {}],
        posts: [
            {
                imageUrl: "https://e.com/cover.png#top",
                link: "https://e.com/post",
                content:
                    '<img src="/figure.png"><img src="https://e.com/cover.png">',
            },
            {
                imageUrl: "https://e.com/logo.png",
                link: "https://e.com/other",
                content: "",
            },
        ],
        artwork: ["https://e.com/thumb.jpg", "not a url"],
    })
    assert.deepEqual(
        [...uses],
        [
            ["https://e.com/logo.png", ["artwork"]],
            ["https://e.com/cover.png", ["artwork", "inline"]],
            ["https://e.com/figure.png", ["inline"]],
            ["https://e.com/thumb.jpg", ["artwork"]],
        ],
    )
})

test("img tags are found as with the pattern for them, in random texts", () => {
    const pattern = /<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi
    const parts = ["<img", "<img ", "<IMG ", "<imgs ", '"', "'", ">", "/", " "]
    parts.push(
        'src="https://a.example/1.png"',
        " src='https://a.example/2.png'",
    )
    parts.push("<", "=", "alt", "\n", "x")
    let seed = 7
    const next = (below: number) => {
        seed = (seed * 48_271) % 2_147_483_647
        return seed % below
    }
    for (let run = 0; run < 40_000; run += 1) {
        const html = Array.from(
            { length: 1 + next(16) },
            () => parts[next(parts.length)],
        ).join("")
        // Alone, each tag gives the pictures it gives in the text.
        const alone = (html.match(pattern) ?? []).flatMap((tag) =>
            inlineImageUrls(tag),
        )
        assert.deepEqual(
            inlineImageUrls(html),
            [...new Set(alone)],
            JSON.stringify(html),
        )
    }
})

test("the pictures of a broken text of 1 MB are found at once", () => {
    for (const part of ["<img ", '<img "', `<img "'`, `<img '"`, "<img a='"]) {
        const html = part.repeat(Math.ceil(1_000_000 / part.length))
        const started = performance.now()
        inlineImageUrls(html)
        const took = performance.now() - started
        assert.ok(took < 3_000, `${part}: ${Math.round(took)} ms`)
    }
})

import assert from "node:assert/strict"
import { test } from "node:test"
import { Source } from "../sources/source.js"
import { imageUrlFor } from "./imageUrl.js"

const source = new Source({
    rssLink: "https://e.com/feed",
    kind: "video",
    imageUrl: "https://e.com/source.png",
    lastFetchAt: new Date(0),
})

test("the fallback chain is Post image, then Source image, then Kind icon", () => {
    assert.deepEqual(
        imageUrlFor({ imageUrl: "https://e.com/post.png", source }, 160),
        { type: "image", url: "https://e.com/post.png" },
    )
    assert.deepEqual(imageUrlFor({ source }, 160), {
        type: "image",
        url: "https://e.com/source.png",
    })
    assert.deepEqual(imageUrlFor({ source: { kind: "podcast" } }, 480), {
        type: "kindIcon",
        kind: "podcast",
    })
    assert.deepEqual(imageUrlFor({ imageUrl: "" }, 480), {
        type: "kindIcon",
        kind: null,
    })
    assert.deepEqual(imageUrlFor(source, 1200), {
        type: "image",
        url: "https://e.com/source.png",
    })
})

test("archived variants win, using the smallest that is wide enough", () => {
    const archivedImage = {
        urls: {
            "160": "https://cdn/160.webp",
            "480": "https://cdn/480.webp",
            original: "https://cdn/original",
        },
    }
    const post = { imageUrl: "https://e.com/post.png", archivedImage, source }
    assert.equal(imageUrlFor(post, 160).type, "image")
    assert.deepEqual(imageUrlFor(post, 160), {
        type: "image",
        url: "https://cdn/160.webp",
    })
    assert.deepEqual(imageUrlFor(post, 480), {
        type: "image",
        url: "https://cdn/480.webp",
    })
    assert.deepEqual(imageUrlFor(post, 1200), {
        type: "image",
        url: "https://cdn/original",
    })
})

import assert from "node:assert/strict"
import { test } from "node:test"
import { ImageAsset } from "./imageAsset.js"

const at = new Date("2026-12-10T10:00:00Z")
const later = new Date("2026-12-10T11:00:00Z")

function ready(variants: ImageAsset["variants"]) {
    return new ImageAsset({
        originUrl: "https://e.com/a.jpg",
        status: "ready",
        contentHash: "aa",
        variants,
        createdAt: at,
    })
}

test("a copy identical to a smaller one is folded into it, and its object is released (#80)", () => {
    const asset = ready({
        "160": "k/160.webp",
        "480": "k/480.webp",
        "1200": "k/1200.webp",
    })
    const digests = new Map([
        ["k/160.webp", "small"],
        ["k/480.webp", "thumb"],
        ["k/1200.webp", "thumb"],
    ])

    const { asset: folded, released } = asset.foldDuplicates(digests, later)

    assert.deepEqual(folded.variants, {
        "160": "k/160.webp",
        "480": "k/480.webp",
        "1200": "k/480.webp",
    })
    assert.deepEqual(released, ["k/1200.webp"])
    assert.equal(folded.updatedAt, later)
})

test("an image no wider than the smallest size keeps one file (#80)", () => {
    const { asset, released } = ready({
        "160": "k/160.webp",
        "480": "k/480.webp",
        "1200": "k/1200.webp",
    }).foldDuplicates(
        new Map([
            ["k/160.webp", "same"],
            ["k/480.webp", "same"],
            ["k/1200.webp", "same"],
        ]),
        later,
    )
    assert.deepEqual(asset.variants, {
        "160": "k/160.webp",
        "480": "k/160.webp",
        "1200": "k/160.webp",
    })
    assert.deepEqual(released, ["k/480.webp", "k/1200.webp"])
})

test("distinct copies, unread copies and already folded ones are left alone (#80)", () => {
    const asset = ready({
        "160": "k/160.webp",
        "480": "k/480.webp",
        "1200": "k/480.webp",
    })
    const unchanged = asset.foldDuplicates(
        new Map([["k/160.webp", "small"]]),
        later,
    )
    assert.equal(unchanged.asset, asset)
    assert.deepEqual(unchanged.released, [])
})

test("an original left by an instance from before #80 is dropped and its key returned (review round 1)", () => {
    const legacy = ready({
        original: "k/original.jpg",
        "160": "k/160.webp",
    } as ImageAsset["variants"])
    const { asset, original } = legacy.withoutOriginal(later)
    assert.equal(original, "k/original.jpg")
    assert.deepEqual(asset.variants, { "160": "k/160.webp" })
    assert.equal(asset.updatedAt, later)

    const current = ready({ "160": "k/160.webp" })
    assert.equal(current.withoutOriginal(later).asset, current)
    assert.equal(current.withoutOriginal(later).original, undefined)
})

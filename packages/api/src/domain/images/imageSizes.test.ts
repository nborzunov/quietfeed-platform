import assert from "node:assert/strict"
import { test } from "node:test"
import {
    collapsedFiles,
    collapsedSizes,
    IMAGE_SIZES_BY_USE,
    imageSizesFor,
    INLINE_IMAGE_SIZE,
} from "./imageSizes.js"

test("artwork keeps the list and detail sizes, inline images only the large one (#80)", () => {
    assert.deepEqual(imageSizesFor(["artwork"]), [160, 480])
    assert.deepEqual(imageSizesFor(["inline"]), [1200])
    assert.deepEqual(imageSizesFor(["inline", "artwork"]), [160, 480, 1200])
    assert.deepEqual(imageSizesFor(["artwork", "artwork"]), [160, 480])
})

test("an unknown use keeps every size", () => {
    assert.deepEqual(imageSizesFor([]), [160, 480, 1200])
})

test("a size the image is no wider than collapses with every larger size into one file (#80)", () => {
    const all = [160, 480, 1200] as const
    assert.deepEqual(collapsedSizes(2000, all), [[160], [480], [1200]])
    assert.deepEqual(collapsedSizes(1200, all), [[160], [480], [1200]])
    assert.deepEqual(collapsedSizes(640, all), [[160], [480], [1200]])
    assert.deepEqual(collapsedSizes(480, all), [[160], [480, 1200]])
    assert.deepEqual(collapsedSizes(320, all), [[160], [480, 1200]])
    assert.deepEqual(collapsedSizes(160, all), [[160, 480, 1200]])
    assert.deepEqual(collapsedSizes(90, [480, 160]), [[160, 480]])
    assert.deepEqual(collapsedSizes(320, [1200]), [[1200]])
})

test("a collapsed file is named after the first ladder size the image fits, whatever the use (review round 1, #80)", () => {
    assert.deepEqual(collapsedFiles(320, [1200]), [
        { name: 480, sizes: [1200] },
    ])
    assert.deepEqual(collapsedFiles(320, [160, 480, 1200]), [
        { name: 160, sizes: [160] },
        { name: 480, sizes: [480, 1200] },
    ])
    assert.deepEqual(collapsedFiles(100, [480]), [{ name: 160, sizes: [480] }])
    assert.deepEqual(collapsedFiles(2000, [480, 1200]), [
        { name: 480, sizes: [480] },
        { name: 1200, sizes: [1200] },
    ])
})

test("inline images show at the largest inline size (review round 1, #80)", () => {
    assert.equal(INLINE_IMAGE_SIZE, Math.max(...IMAGE_SIZES_BY_USE.inline))
})

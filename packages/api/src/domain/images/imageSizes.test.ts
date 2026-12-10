import assert from "node:assert/strict"
import { test } from "node:test"
import { collapsedFiles, INLINE_IMAGE_SIZE } from "./imageSizes.js"

test("a size the image is no wider than collapses with every larger size into one file (#80)", () => {
    const sizes = (width: number) =>
        collapsedFiles(width).map((file) => file.sizes)
    assert.deepEqual(sizes(2000), [[160], [480], [1200]])
    assert.deepEqual(sizes(1200), [[160], [480], [1200]])
    assert.deepEqual(sizes(640), [[160], [480], [1200]])
    assert.deepEqual(sizes(480), [[160], [480, 1200]])
    assert.deepEqual(sizes(320), [[160], [480, 1200]])
    assert.deepEqual(sizes(160), [[160, 480, 1200]])
    assert.deepEqual(sizes(90), [[160, 480, 1200]])
})

test("a collapsed file is named after the first size the image fits (#80)", () => {
    assert.deepEqual(collapsedFiles(320), [
        { name: 160, sizes: [160] },
        { name: 480, sizes: [480, 1200] },
    ])
    assert.deepEqual(collapsedFiles(100), [
        { name: 160, sizes: [160, 480, 1200] },
    ])
})

test("images in article text show at the largest size (#80)", () => {
    assert.equal(INLINE_IMAGE_SIZE, 1200)
})

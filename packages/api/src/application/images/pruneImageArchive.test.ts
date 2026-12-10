import assert from "node:assert/strict"
import { test } from "node:test"
import { ImageAsset } from "../../domain/images/imageAsset.js"
import { memoryImageBucket } from "../../test/support/memoryImageArchive.js"
import { memoryRepositories } from "../../test/support/memoryRepositories.js"
import { pruneImageArchive } from "./pruneImageArchive.js"

const now = new Date("2026-12-10T10:00:00Z")

function ready(name: string, variants: ImageAsset["variants"]) {
    return new ImageAsset({
        originUrl: `https://e.com/${name}.jpg`,
        status: "ready",
        contentHash: name,
        variants,
        createdAt: now,
    })
}

/** A legacy archive after migration 0015: originals queued, copies as written before #80. */
function world() {
    const repositories = memoryRepositories({
        imageAssets: [
            // A 320 px YouTube thumbnail: its 480 and 1200 copies are the same picture.
            ready("thumb", {
                "160": "images/th/thumb/160.webp",
                "480": "images/th/thumb/480.webp",
                "1200": "images/th/thumb/1200.webp",
            }),
            // A 2,000 px photo: every copy differs.
            ready("photo", {
                "160": "images/ph/photo/160.webp",
                "480": "images/ph/photo/480.webp",
                "1200": "images/ph/photo/1200.webp",
            }),
            new ImageAsset({
                originUrl: "https://e.com/p.jpg",
                createdAt: now,
            }),
        ],
    })
    const bucket = memoryImageBucket()
    const put = (key: string, body: string) =>
        bucket.put(key, Buffer.from(body), "image/webp")
    return {
        repositories,
        bucket,
        async seed() {
            await put("images/th/thumb/original.jpg", "jpeg")
            await put("images/th/thumb/160.webp", "160 wide")
            await put("images/th/thumb/480.webp", "320 wide")
            await put("images/th/thumb/1200.webp", "320 wide")
            await put("images/ph/photo/original.png", "png")
            await put("images/ph/photo/160.webp", "160 wide")
            await put("images/ph/photo/480.webp", "480 wide")
            await put("images/ph/photo/1200.webp", "1200 wide")
            await repositories.imageAssets.queueObjectDeletions([
                "images/th/thumb/original.jpg",
                "images/ph/photo/original.png",
            ])
        },
        deps: {
            imageAssets: repositories.imageAssets,
            bucket,
            now: () => now,
        },
    }
}

test("pruning folds duplicate copies and deletes originals and duplicates from storage (#80)", async () => {
    const w = world()
    await w.seed()

    const result = await pruneImageArchive(w.deps, { pageSize: 1 })

    assert.deepEqual(result, { folded: 1, deleted: 3 })
    assert.deepEqual(
        (
            await w.repositories.imageAssets.findByOriginUrl(
                "https://e.com/thumb.jpg",
            )
        )?.variants,
        {
            "160": "images/th/thumb/160.webp",
            "480": "images/th/thumb/480.webp",
            "1200": "images/th/thumb/480.webp",
        },
    )
    assert.deepEqual([...w.bucket.objects.keys()].sort(), [
        "images/ph/photo/1200.webp",
        "images/ph/photo/160.webp",
        "images/ph/photo/480.webp",
        "images/th/thumb/160.webp",
        "images/th/thumb/480.webp",
    ])
    assert.deepEqual(
        await w.repositories.imageAssets.listObjectDeletions(10),
        [],
    )
})

test("pruning again changes nothing (#80)", async () => {
    const w = world()
    await w.seed()
    await pruneImageArchive(w.deps)
    const objects = [...w.bucket.objects.keys()]

    assert.deepEqual(await pruneImageArchive(w.deps), { folded: 0, deleted: 0 })
    assert.deepEqual([...w.bucket.objects.keys()], objects)
})

test("an object another asset still lists is kept, only forgotten (#80)", async () => {
    const w = world()
    await w.seed()
    // Identical bytes from another URL archived after #80 reuse the key.
    await w.repositories.imageAssets.save(
        ready("mirror", { "1200": "images/th/thumb/1200.webp" }),
    )
    await w.repositories.imageAssets.queueObjectDeletions([
        "images/th/thumb/1200.webp",
    ])

    await pruneImageArchive(w.deps)

    assert.ok(w.bucket.objects.has("images/th/thumb/1200.webp"))
    assert.deepEqual(
        await w.repositories.imageAssets.listObjectDeletions(10),
        [],
    )
})

test("a copy missing from storage is left as it is (#80)", async () => {
    const w = world()
    await w.seed()
    w.bucket.objects.delete("images/th/thumb/1200.webp")

    const result = await pruneImageArchive(w.deps)

    assert.equal(result.folded, 0)
    assert.equal(
        (
            await w.repositories.imageAssets.findByOriginUrl(
                "https://e.com/thumb.jpg",
            )
        )?.variants["1200"],
        "images/th/thumb/1200.webp",
    )
})

import assert from "node:assert/strict"
import { test } from "node:test"
import { ImageAsset } from "../../domain/images/imageAsset.js"
import { memoryImageBucket } from "../../test/support/memoryImageArchive.js"
import { testStorage } from "../../test/support/testStorage.js"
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
async function world() {
    const repositories = await testStorage({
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
        /** Registers an image and saves its archive, as the app does. */
        async archive(asset: ImageAsset) {
            const { originUrl, createdAt } = asset
            await repositories.imageAssets.register(
                new ImageAsset({ originUrl, createdAt }),
            )
            await repositories.imageAssets.save(asset)
        },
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

test("pruning points duplicate copies at the kept one and deletes only originals (#80)", async () => {
    const w = await world()
    await w.seed()

    const result = await pruneImageArchive(w.deps, { pageSize: 1 })

    assert.deepEqual(result, { folded: 1, deleted: 2 })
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
    assert.deepEqual(
        await w.repositories.imageAssets.claimObjectDeletions(10),
        [],
    )
})

test("a folded duplicate's URL was handed out, so its object stays (#80)", async () => {
    const w = await world()
    await w.seed()

    await pruneImageArchive(w.deps)

    assert.deepEqual([...w.bucket.objects.keys()].sort(), [
        "images/ph/photo/1200.webp",
        "images/ph/photo/160.webp",
        "images/ph/photo/480.webp",
        "images/th/thumb/1200.webp",
        "images/th/thumb/160.webp",
        "images/th/thumb/480.webp",
    ])
})

test("an original written after migration 0015 (a rolling deploy) is stripped and deleted too (#80)", async () => {
    const w = await world()
    await w.seed()
    const late = new ImageAsset({
        originUrl: "https://e.com/late.jpg",
        status: "ready",
        contentHash: "late",
        variants: {
            original: "images/la/late/original.jpg",
            "160": "images/la/late/160.webp",
        } as ImageAsset["variants"],
        createdAt: now,
    })
    await w.archive(late)
    await w.bucket.put(
        "images/la/late/original.jpg",
        Buffer.from("jpeg"),
        "image/jpeg",
    )
    await w.bucket.put(
        "images/la/late/160.webp",
        Buffer.from("160"),
        "image/webp",
    )

    await pruneImageArchive(w.deps)

    assert.deepEqual(
        (
            await w.repositories.imageAssets.findByOriginUrl(
                "https://e.com/late.jpg",
            )
        )?.variants,
        { "160": "images/la/late/160.webp" },
    )
    assert.equal(w.bucket.objects.has("images/la/late/original.jpg"), false)
    assert.ok(w.bucket.objects.has("images/la/late/160.webp"))
})

test("pruning again changes nothing (#80)", async () => {
    const w = await world()
    await w.seed()
    await pruneImageArchive(w.deps)
    const objects = [...w.bucket.objects.keys()]

    assert.deepEqual(await pruneImageArchive(w.deps), { folded: 0, deleted: 0 })
    assert.deepEqual([...w.bucket.objects.keys()], objects)
})

test("an object another asset still lists is kept, only forgotten (#80)", async () => {
    const w = await world()
    await w.seed()
    // Identical bytes from another URL reuse the key.
    await w.archive(ready("mirror", { "160": "images/th/thumb/original.jpg" }))
    await w.repositories.imageAssets.queueObjectDeletions([
        "images/th/thumb/original.jpg",
    ])

    await pruneImageArchive(w.deps)

    assert.ok(w.bucket.objects.has("images/th/thumb/original.jpg"))
    assert.deepEqual(
        await w.repositories.imageAssets.claimObjectDeletions(10),
        [],
    )
})

test("an asset saved with a queued key takes it off the queue (#80)", async () => {
    const w = await world()
    await w.seed()
    await w.archive(ready("mirror", { "160": "images/th/thumb/original.jpg" }))
    assert.deepEqual(
        await w.repositories.imageAssets.claimObjectDeletions(10),
        [{ key: "images/ph/photo/original.png", inUse: false }],
    )
})

test("keys claimed for a bucket delete that fails stay on the queue (#80)", async () => {
    const w = await world()
    await w.seed()
    const failing = {
        ...w.bucket,
        async delete() {
            throw new Error("bucket unreachable")
        },
    }
    await assert.rejects(
        pruneImageArchive({ ...w.deps, bucket: failing }),
        /bucket unreachable/,
    )
    assert.deepEqual(
        (await w.repositories.imageAssets.claimObjectDeletions(10))
            .map((row) => row.key)
            .sort(),
        ["images/ph/photo/original.png", "images/th/thumb/original.jpg"],
    )
})

test("a prune stopped between claiming keys and deleting them loses none: the next run deletes them (#80)", async () => {
    const w = await world()
    await w.seed()
    let reached!: () => void
    const deleting = new Promise<void>((resolve) => (reached = resolve))
    const stopped = {
        ...w.bucket,
        // The process dies here: the delete never finishes.
        delete: () => {
            reached()
            return new Promise<void>(() => {})
        },
    }
    void pruneImageArchive({ ...w.deps, bucket: stopped })
    await deleting

    const result = await pruneImageArchive(w.deps)

    assert.equal(result.deleted, 2)
    assert.ok(!w.bucket.objects.has("images/th/thumb/original.jpg"))
    assert.ok(!w.bucket.objects.has("images/ph/photo/original.png"))
})

test("a copy missing from storage is left as it is (#80)", async () => {
    const w = await world()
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

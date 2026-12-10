import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { describe, test } from "node:test"
import { ImageAsset } from "../../domain/images/imageAsset.js"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import {
    memoryImageArchiveQueue,
    memoryImageBucket,
} from "../../test/support/memoryImageArchive.js"
import { memoryRepositories } from "../../test/support/memoryRepositories.js"
import { archiveImage } from "./archiveImage.js"
import {
    archivedImageReader,
    ownImageUrl,
    withArchivedImages,
} from "./archivedImages.js"
import { backfillImages, type BackfillCursor } from "./backfillImages.js"
import {
    ImageRejected,
    type ImageFetcher,
    type ImageProcessor,
} from "./imageArchive.js"
import { requestImageArchive } from "./requestImageArchive.js"

const now = new Date("2026-11-23T10:00:00Z")
const BYTES = Buffer.from("pretend these are image bytes")
const HASH = createHash("sha256").update(BYTES).digest("hex")

const processor: ImageProcessor = {
    async process(_bytes, sizes = [160, 480, 1200]) {
        return sizes.map((size) => ({
            variant: `${size}` as const,
            bytes: Buffer.from(`${size}`),
            contentType: "image/webp",
            extension: "webp",
        }))
    },
}

function fetcherReturning(
    result: () => Promise<Buffer>,
): ImageFetcher & { calls: string[] } {
    const calls: string[] = []
    return {
        calls,
        async fetch(url) {
            calls.push(url)
            return { bytes: await result(), contentType: "image/png" }
        },
    }
}

function archiveDeps(fetcher: ImageFetcher) {
    const repositories = memoryRepositories()
    const bucket = memoryImageBucket()
    return {
        repositories,
        bucket,
        deps: {
            imageAssets: repositories.imageAssets,
            fetcher,
            processor,
            bucket,
            now: () => now,
        },
    }
}

describe("archiving one image", () => {
    test("stores every variant under content-hash keys and marks the asset ready", async () => {
        const fetcher = fetcherReturning(async () => BYTES)
        const { deps, bucket, repositories } = archiveDeps(fetcher)

        const asset = await archiveImage("https://e.com/a.png", deps)

        assert.equal(asset.status, "ready")
        assert.equal(asset.contentHash, HASH)
        assert.equal(asset.attempts, 1)
        const prefix = `images/${HASH.slice(0, 2)}/${HASH}`
        assert.deepEqual(asset.variants, {
            "160": `${prefix}/160.webp`,
            "480": `${prefix}/480.webp`,
            "1200": `${prefix}/1200.webp`,
        })
        assert.equal(bucket.objects.size, 3)
        assert.equal(
            bucket.objects.get(`${prefix}/480.webp`)?.contentType,
            "image/webp",
        )
        assert.equal(
            (
                await repositories.imageAssets.findByOriginUrl(
                    "https://e.com/a.png",
                )
            )?.status,
            "ready",
        )
    })

    test("a ready asset is not fetched again; identical bytes share objects", async () => {
        const fetcher = fetcherReturning(async () => BYTES)
        const { deps, bucket } = archiveDeps(fetcher)
        await archiveImage("https://e.com/a.png", deps)
        await archiveImage("https://e.com/a.png", deps)
        assert.equal(fetcher.calls.length, 1)

        const other = await archiveImage("https://mirror.e.com/a.png", deps)
        assert.equal(other.contentHash, HASH)
        assert.equal(bucket.objects.size, 3)
    })

    test("sizes collapsed into one file share its key, and that file is written once (#80)", async () => {
        const { deps, bucket } = archiveDeps(
            fetcherReturning(async () => BYTES),
        )
        const narrow: ImageProcessor = {
            async process() {
                return [
                    {
                        variant: "160",
                        sizes: [160],
                        bytes: Buffer.from("160"),
                        contentType: "image/webp",
                        extension: "webp",
                    },
                    {
                        variant: "480",
                        sizes: [480, 1200],
                        bytes: Buffer.from("320 wide"),
                        contentType: "image/webp",
                        extension: "webp",
                    },
                ]
            },
        }
        const asset = await archiveImage("https://e.com/thumb.jpg", {
            ...deps,
            processor: narrow,
        })
        const prefix = `images/${HASH.slice(0, 2)}/${HASH}`
        assert.deepEqual(asset.variants, {
            "160": `${prefix}/160.webp`,
            "480": `${prefix}/480.webp`,
            "1200": `${prefix}/480.webp`,
        })
        assert.equal(bucket.puts, 2)
        assert.deepEqual([...bucket.objects.keys()].sort(), [
            `${prefix}/160.webp`,
            `${prefix}/480.webp`,
        ])
    })

    test("an image is stored only in the sizes its uses need (#80)", async () => {
        const asked: (readonly number[] | undefined)[] = []
        const { deps } = archiveDeps(fetcherReturning(async () => BYTES))
        const recording: ImageProcessor = {
            async process(bytes, sizes) {
                asked.push(sizes)
                return processor.process(bytes, sizes)
            },
        }
        const artwork = await archiveImage(
            "https://e.com/cover.jpg",
            { ...deps, processor: recording },
            { uses: ["artwork"] },
        )
        assert.deepEqual(Object.keys(artwork.variants).sort(), ["160", "480"])
        const inline = await archiveImage(
            "https://e.com/figure.jpg",
            { ...deps, processor: recording },
            { uses: ["inline"] },
        )
        assert.deepEqual(Object.keys(inline.variants), ["1200"])
        const unknown = await archiveImage("https://e.com/any.jpg", {
            ...deps,
            processor: recording,
        })
        assert.deepEqual(Object.keys(unknown.variants).sort(), [
            "1200",
            "160",
            "480",
        ])
        assert.deepEqual(asked, [[160, 480], [1200], [160, 480, 1200]])
    })

    test("a permanent refusal marks the asset failed without throwing", async () => {
        const { deps, bucket } = archiveDeps(
            fetcherReturning(async () => {
                throw new ImageRejected(
                    "Content type text/html is not an image",
                )
            }),
        )
        const asset = await archiveImage("https://e.com/page", deps)
        assert.equal(asset.status, "failed")
        assert.match(asset.lastError ?? "", /not an image/)
        assert.equal(bucket.objects.size, 0)
    })

    test("a transient failure is recorded and rethrown so the job retries, then succeeds", async () => {
        let calls = 0
        const { deps, repositories } = archiveDeps(
            fetcherReturning(async () => {
                calls += 1
                if (calls === 1) throw new Error("socket hang up")
                return BYTES
            }),
        )
        await assert.rejects(
            archiveImage("https://e.com/a.png", deps),
            /hang up/,
        )
        const failed = await repositories.imageAssets.findByOriginUrl(
            "https://e.com/a.png",
        )
        assert.equal(failed?.status, "failed")
        assert.equal(failed?.attempts, 1)

        const retried = await archiveImage("https://e.com/a.png", deps)
        assert.equal(retried.status, "ready")
        assert.equal(retried.attempts, 2)
        assert.equal(retried.lastError, undefined)
    })
})

describe("requesting archives", () => {
    test("registers pending assets and queues only images not yet ready or failed", async () => {
        const repositories = memoryRepositories({
            imageAssets: [
                new ImageAsset({
                    originUrl: "https://e.com/ready.png",
                    status: "ready",
                    contentHash: HASH,
                    createdAt: now,
                }),
                new ImageAsset({
                    originUrl: "https://e.com/failed.png",
                    status: "failed",
                    createdAt: now,
                }),
                new ImageAsset({
                    originUrl: "https://e.com/pending.png",
                    createdAt: now,
                }),
            ],
        })
        const queue = memoryImageArchiveQueue()
        const queued = await requestImageArchive(
            [
                "https://e.com/new.png",
                "https://e.com/new.png#again",
                "https://e.com/ready.png",
                "https://e.com/failed.png",
                "https://e.com/pending.png",
                "data:image/png;base64,AAAA",
                "not a url",
            ],
            { imageAssets: repositories.imageAssets, queue, now: () => now },
        )
        assert.deepEqual(queued, [
            "https://e.com/new.png",
            "https://e.com/pending.png",
        ])
        assert.deepEqual(queue.queued, queued)
        assert.equal(
            (
                await repositories.imageAssets.findByOriginUrl(
                    "https://e.com/new.png",
                )
            )?.status,
            "pending",
        )
    })
})

describe("requesting archives by use (#80)", () => {
    test("each queued image carries its uses; an image of unknown use carries none", async () => {
        const repositories = memoryRepositories()
        const queue = memoryImageArchiveQueue()
        await requestImageArchive(
            [
                "https://e.com/cover.png",
                "https://e.com/figure.png#x",
                "https://e.com/unknown.png",
            ],
            { imageAssets: repositories.imageAssets, queue, now: () => now },
            {
                uses: new Map([
                    ["https://e.com/cover.png", ["artwork"] as const],
                    ["https://e.com/figure.png", ["inline"] as const],
                ]),
            },
        )
        assert.deepEqual(
            [...queue.uses],
            [
                ["https://e.com/cover.png", ["artwork"]],
                ["https://e.com/figure.png", ["inline"]],
                ["https://e.com/unknown.png", undefined],
            ],
        )
    })
})

describe("an image asked for a size it lacks (review round 1, #80)", () => {
    const artworkOnly = (originUrl: string) =>
        new ImageAsset({
            originUrl,
            status: "ready",
            contentHash: HASH,
            variants: { "160": "k/160.webp", "480": "k/480.webp" },
            createdAt: now,
        })

    test("a ready image asked for a use needing a missing size is queued again; one that has it, or of unknown use, is not", async () => {
        const repositories = memoryRepositories({
            imageAssets: [
                artworkOnly("https://e.com/cover.png"),
                artworkOnly("https://e.com/thumb.png"),
                artworkOnly("https://e.com/any.png"),
            ],
        })
        const queue = memoryImageArchiveQueue()
        const queued = await requestImageArchive(
            [
                "https://e.com/cover.png",
                "https://e.com/thumb.png",
                "https://e.com/any.png",
            ],
            { imageAssets: repositories.imageAssets, queue, now: () => now },
            {
                uses: new Map([
                    ["https://e.com/cover.png", ["artwork", "inline"] as const],
                    ["https://e.com/thumb.png", ["artwork"] as const],
                ]),
            },
        )
        assert.deepEqual(queued, ["https://e.com/cover.png"])
        assert.deepEqual(queue.uses.get("https://e.com/cover.png"), [
            "artwork",
            "inline",
        ])
    })

    test("archiving adds the missing sizes and keeps the ones stored", async () => {
        const fetcher = fetcherReturning(async () => BYTES)
        const { deps, repositories } = archiveDeps(fetcher)
        await repositories.imageAssets.save(
            artworkOnly("https://e.com/cover.png"),
        )
        const asked: (readonly number[] | undefined)[] = []
        const asset = await archiveImage(
            "https://e.com/cover.png",
            {
                ...deps,
                processor: {
                    async process(bytes, sizes) {
                        asked.push(sizes)
                        return processor.process(bytes, sizes)
                    },
                },
            },
            { uses: ["inline"] },
        )
        const prefix = `images/${HASH.slice(0, 2)}/${HASH}`
        assert.equal(fetcher.calls.length, 1)
        assert.deepEqual(asked, [[160, 480, 1200]])
        assert.deepEqual(asset.variants, {
            "160": `${prefix}/160.webp`,
            "480": `${prefix}/480.webp`,
            "1200": `${prefix}/1200.webp`,
        })

        await archiveImage("https://e.com/cover.png", deps, {
            uses: ["artwork", "inline"],
        })
        assert.equal(fetcher.calls.length, 1)
    })

    test("a ready image stays ready, with its sizes, when adding sizes fails", async () => {
        const { deps, repositories } = archiveDeps(
            fetcherReturning(async () => {
                throw new ImageRejected("404 from the provider")
            }),
        )
        await repositories.imageAssets.save(
            artworkOnly("https://e.com/gone.png"),
        )
        const asset = await archiveImage("https://e.com/gone.png", deps, {
            uses: ["inline"],
        })
        assert.equal(asset.status, "ready")
        const stored = await repositories.imageAssets.findByOriginUrl(
            "https://e.com/gone.png",
        )
        assert.equal(stored?.status, "ready")
        assert.deepEqual(Object.keys(stored?.variants ?? {}).sort(), [
            "160",
            "480",
        ])
    })
})

describe("backfill", () => {
    const rssLink = "https://e.com/feed"
    const post = (
        id: string,
        extra: Partial<ConstructorParameters<typeof Post>[0]> = {},
    ) =>
        new Post({
            id,
            rssLink,
            title: id,
            link: `https://e.com/${id}`,
            publishedAt: new Date("2026-01-01T00:00:00Z"),
            content: "",
            contentSnippet: "",
            summary: "",
            ...extra,
        })

    function setup() {
        const repositories = memoryRepositories({
            sources: [
                new Source({
                    rssLink,
                    imageUrl: "https://e.com/source.png",
                    lastFetchAt: now,
                }),
            ],
            posts: [
                post("p1", { imageUrl: "https://e.com/p1.png" }),
                post("p2", { content: '<p><img src="/inline.jpg"></p>' }),
                post("p3"),
                post("p4", { imageUrl: "https://e.com/p4.png" }),
                post("p5", { imageUrl: "https://e.com/p5.png" }),
            ],
            imageAssets: [
                new ImageAsset({
                    originUrl: "https://e.com/p5.png",
                    status: "ready",
                    contentHash: HASH,
                    // Its artwork sizes: a ready image lacking them is queued again.
                    variants: { "160": "p5/160.webp", "480": "p5/480.webp" },
                    createdAt: now,
                }),
                // Its job was lost (Redis was down) two hours ago.
                new ImageAsset({
                    originUrl: "https://e.com/lost.png",
                    createdAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
                }),
            ],
        })
        const queue = memoryImageArchiveQueue()
        return {
            repositories,
            queue,
            deps: { ...repositories, queue, now: () => now },
        }
    }

    async function run(
        deps: ReturnType<typeof setup>["deps"],
        start: BackfillCursor = { phase: "sources" },
    ) {
        const cursors: BackfillCursor[] = []
        let cursor: BackfillCursor | null = start
        while (cursor) {
            cursors.push(cursor)
            const step = await backfillImages(cursor, deps, {
                batchSize: 2,
                stalePendingAfterMs: 60 * 60 * 1000,
            })
            cursor = step.next
        }
        return cursors
    }

    test("queues Source images, lost jobs and every Post image in bounded steps", async () => {
        const { deps, queue } = setup()
        const cursors = await run(deps)
        assert.deepEqual(cursors, [
            { phase: "sources" },
            { phase: "posts" },
            { phase: "posts", afterPostId: "p2" },
            { phase: "posts", afterPostId: "p4" },
        ])
        assert.deepEqual(queue.queued, [
            "https://e.com/source.png",
            "https://e.com/lost.png",
            "https://e.com/p1.png",
            "https://e.com/inline.jpg",
            "https://e.com/p4.png",
        ])
    })

    test("queues each image with its uses; a lost job's image, of unknown use, keeps every size (#80)", async () => {
        const { deps, queue } = setup()
        await run(deps)
        assert.deepEqual(
            [...queue.uses],
            [
                ["https://e.com/source.png", ["artwork"]],
                ["https://e.com/lost.png", undefined],
                ["https://e.com/p1.png", ["artwork"]],
                ["https://e.com/inline.jpg", ["inline"]],
                ["https://e.com/p4.png", ["artwork"]],
            ],
        )
    })

    test("resumes from a cursor and is idempotent when repeated", async () => {
        const { deps, queue } = setup()
        await run(deps, { phase: "posts", afterPostId: "p2" })
        assert.deepEqual(queue.queued, ["https://e.com/p4.png"])

        const again = await backfillImages(
            { phase: "posts", afterPostId: "p2" },
            deps,
            { batchSize: 2, stalePendingAfterMs: 0 },
        )
        assert.equal(again.queued, 1)
        assert.deepEqual(queue.queued, ["https://e.com/p4.png"])
    })
})

describe("archived images in responses", () => {
    const ready = (originUrl: string, hash: string) =>
        new ImageAsset({
            originUrl,
            status: "ready",
            contentHash: hash,
            variants: {
                "160": `images/${hash}/160.webp`,
                "480": `images/${hash}/480.webp`,
                "1200": `images/${hash}/1200.webp`,
            },
            createdAt: now,
        })

    function reader(base = "https://img.test/") {
        const repositories = memoryRepositories({
            imageAssets: [
                ready("https://e.com/p.png", "aa"),
                ready("https://e.com/inline.png", "bb"),
                ready("https://e.com/s.png", "cc"),
                new ImageAsset({
                    originUrl: "https://e.com/pending.png",
                    createdAt: now,
                }),
            ],
        })
        let queries = 0
        const imageAssets = {
            ...repositories.imageAssets,
            async findByOriginUrls(urls: string[]) {
                queries += 1
                return repositories.imageAssets.findByOriginUrls(urls)
            },
        }
        return {
            reader: archivedImageReader(imageAssets, base),
            queries: () => queries,
        }
    }

    test("Posts and Sources get archived URLs in one query; pending ones keep provider URLs", async () => {
        const { reader: images, queries } = reader()
        const { posts, sources } = await withArchivedImages(images, {
            posts: [
                {
                    imageUrl: "https://e.com/p.png",
                    link: "https://e.com/post",
                    content:
                        '<img src="/inline.png" srcset="/inline@2x.png 2x"><img src="https://e.com/pending.png">',
                },
                {
                    imageUrl: "https://e.com/pending.png",
                    link: "https://e.com/x",
                    content: "",
                },
            ],
            sources: [{ imageUrl: "https://e.com/s.png" }, {}],
        })
        assert.equal(queries(), 1)
        assert.equal(
            ownImageUrl(posts[0]!, 480),
            "https://img.test/images/aa/480.webp",
        )
        assert.equal(
            ownImageUrl(posts[0]!, 160),
            "https://img.test/images/aa/160.webp",
        )
        assert.equal(
            posts[0]!.content,
            '<img src="https://img.test/images/bb/1200.webp" ><img src="https://e.com/pending.png">',
        )
        assert.equal(posts[1]!.archivedImage, undefined)
        assert.equal(ownImageUrl(posts[1]!, 480), "https://e.com/pending.png")
        assert.equal(
            ownImageUrl(sources[0]!, 160),
            "https://img.test/images/cc/160.webp",
        )
        assert.equal(ownImageUrl(sources[1]!, 160), undefined)
    })

    test("an inline image without a large copy shows the largest one stored (#80)", async () => {
        const repositories = memoryRepositories({
            imageAssets: [
                new ImageAsset({
                    originUrl: "https://e.com/cover.png",
                    status: "ready",
                    contentHash: "dd",
                    variants: {
                        "160": "images/dd/160.webp",
                        "480": "images/dd/480.webp",
                    },
                    createdAt: now,
                }),
            ],
        })
        const { posts } = await withArchivedImages(
            archivedImageReader(repositories.imageAssets, "https://img.test"),
            {
                posts: [
                    {
                        link: "https://e.com/post",
                        content: '<img src="https://e.com/cover.png">',
                    },
                ],
            },
        )
        assert.equal(
            posts[0]!.content,
            '<img src="https://img.test/images/dd/480.webp">',
        )
    })

    test("an http public base is not offered to readers", async () => {
        const { reader: images, queries } = reader(
            "http://localhost:9000/images",
        )
        const { posts } = await withArchivedImages(images, {
            posts: [
                {
                    imageUrl: "https://e.com/p.png",
                    link: "https://e.com/p",
                    content: "",
                },
            ],
        })
        assert.equal(ownImageUrl(posts[0]!, 480), "https://e.com/p.png")
        assert.equal(queries(), 0)
    })
})

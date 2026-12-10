import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, before, describe, test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import type { Redis } from "ioredis"
import type {
    ImageFetcher,
    ImageProcessor,
} from "../../application/images/imageArchive.js"
import { ImageAsset } from "../../domain/images/imageAsset.js"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { memoryImageBucket } from "../../test/support/memoryImageArchive.js"
import { memoryRepositories } from "../../test/support/memoryRepositories.js"
import {
    skipWithoutDocker,
    startRedisContainer,
    type RedisContainer,
} from "../../test/support/redisContainer.js"
import { JobRuntime, type JobLog } from "../queue/jobRuntime.js"
import {
    closeRedisConnection,
    createRedisConnection,
} from "../redis/redisConnection.js"
import {
    archiveJobId,
    bullmqImageArchiveQueue,
    imageArchiveRequests,
    registerImageJobs,
} from "./imageJobs.js"

const silent: JobLog = {
    debug() {},
    info() {},
    warn() {},
    error() {},
}

async function eventually(
    check: () => void | Promise<void>,
    timeoutMs = 15_000,
) {
    const deadline = Date.now() + timeoutMs
    for (;;) {
        try {
            await check()
            return
        } catch (error) {
            if (Date.now() > deadline) throw error
            await sleep(50)
        }
    }
}

/** Sizes each processed image was asked for, in order. */
const asked: (readonly number[] | undefined)[] = []

const processor: ImageProcessor = {
    async process(bytes, sizes) {
        asked.push(sizes)
        // Stores every size asked for, as the real processor does.
        return (sizes ?? [160, 480, 1200]).map((size) => ({
            variant: `${size}` as const,
            bytes,
            contentType: "image/webp",
            extension: "webp",
        }))
    },
}

describe("image jobs on BullMQ", { skip: skipWithoutDocker() }, () => {
    let redis: RedisContainer
    const connections: Redis[] = []
    const runtimes: JobRuntime[] = []

    function runtime(prefix: string) {
        const producer = createRedisConnection(redis.url, "producer")
        const worker = createRedisConnection(redis.url, "worker")
        connections.push(producer, worker)
        const jobs = new JobRuntime({
            producer,
            worker,
            prefix,
            log: silent,
            retryDelayMs: 100,
        })
        runtimes.push(jobs)
        return jobs
    }

    before(async () => {
        redis = await startRedisContainer()
    })

    after(async () => {
        await Promise.all(runtimes.map((jobs) => jobs.close()))
        await Promise.all(connections.map(closeRedisConnection))
        redis?.remove()
    })

    test("ingest requests archive each URL once; the backfill walks every Post in steps", async () => {
        const rssLink = "https://e.com/feed"
        const posts = Array.from(
            { length: 5 },
            (_, index) =>
                new Post({
                    id: `p${index}`,
                    rssLink,
                    title: "",
                    link: `https://e.com/p${index}`,
                    content: "",
                    contentSnippet: "",
                    summary: "",
                    imageUrl: `https://e.com/p${index}.png`,
                }),
        )
        const repositories = memoryRepositories({
            sources: [
                new Source({
                    rssLink,
                    imageUrl: "https://e.com/logo.png",
                    lastFetchAt: new Date(),
                }),
            ],
            posts,
        })
        const fetched: string[] = []
        const fetcher: ImageFetcher = {
            async fetch(url) {
                fetched.push(url)
                return { bytes: Buffer.from(url), contentType: "image/png" }
            },
        }
        const jobs = runtime(`t-${randomUUID()}`)
        const queue = bullmqImageArchiveQueue(jobs)
        const deps = {
            ...repositories,
            fetcher,
            processor,
            bucket: memoryImageBucket(),
            queue,
            now: () => new Date(),
        }
        registerImageJobs(jobs, deps, {
            log: silent,
            settings: {
                backfillDelayMs: 50,
                backfill: { batchSize: 2, stalePendingAfterMs: 60_000 },
            },
        })
        jobs.start()
        await jobs.schedulersReady()

        const requests = imageArchiveRequests(deps, silent)
        await Promise.all([
            requests.request(["https://e.com/p0.png"]),
            requests.request(["https://e.com/p0.png"]),
        ])
        await eventually(async () => {
            const asset = await repositories.imageAssets.findByOriginUrl(
                "https://e.com/p0.png",
            )
            assert.equal(asset?.status, "ready")
        })
        assert.ok(
            await jobs
                .queue("images")
                .getJob(archiveJobId("https://e.com/p0.png")),
        )

        await jobs.enqueue("image.backfill", {}, { jobId: "backfill-test" })
        await eventually(async () => {
            const ready = await repositories.imageAssets.listByStatus("ready", {
                updatedBefore: new Date(Date.now() + 1000),
                limit: 100,
            })
            assert.equal(ready.length, 6)
        })
        assert.equal(
            new Set(fetched).size,
            fetched.length,
            `refetched: ${fetched}`,
        )
    })

    test("an image archived as artwork gets its large size when later asked as inline (review round 1, #80)", async () => {
        const repositories = memoryRepositories()
        const jobs = runtime(`t-${randomUUID()}`)
        const queue = bullmqImageArchiveQueue(jobs)
        const deps = {
            ...repositories,
            fetcher: {
                async fetch(url: string) {
                    return { bytes: Buffer.from(url), contentType: "image/png" }
                },
            },
            processor: {
                async process(bytes: Buffer, sizes: readonly number[] = []) {
                    return sizes.map((size) => ({
                        variant: `${size}` as "160",
                        bytes,
                        contentType: "image/webp",
                        extension: "webp",
                    }))
                },
            },
            bucket: memoryImageBucket(),
            queue,
            now: () => new Date(),
        }
        registerImageJobs(jobs, deps, { log: silent })
        jobs.start()
        const url = "https://e.com/cover.png"
        const requests = imageArchiveRequests(deps, silent)

        await requests.request([url], { uses: new Map([[url, ["artwork"]]]) })
        await eventually(async () => {
            const asset = await repositories.imageAssets.findByOriginUrl(url)
            assert.equal(asset?.status, "ready")
        })
        await requests.request([url], { uses: new Map([[url, ["inline"]]]) })
        await eventually(async () => {
            const asset = await repositories.imageAssets.findByOriginUrl(url)
            assert.deepEqual(Object.keys(asset?.variants ?? {}).sort(), [
                "1200",
                "160",
                "480",
            ])
        })
    })

    test("an archive job keeps the uses it was asked for; a job without uses keeps every size (#80)", async () => {
        const repositories = memoryRepositories()
        const fetcher: ImageFetcher = {
            async fetch(url) {
                return { bytes: Buffer.from(url), contentType: "image/png" }
            },
        }
        const jobs = runtime(`t-${randomUUID()}`)
        const queue = bullmqImageArchiveQueue(jobs)
        const deps = {
            ...repositories,
            fetcher,
            processor,
            bucket: memoryImageBucket(),
            queue,
            now: () => new Date(),
        }
        registerImageJobs(jobs, deps, { log: silent })
        jobs.start()
        asked.length = 0

        await imageArchiveRequests(deps, silent).request(
            ["https://e.com/figure.png"],
            { uses: new Map([["https://e.com/figure.png", ["inline"]]]) },
        )
        // A job queued before #80 has no uses.
        await jobs.enqueue(
            "image.archive",
            { originUrl: "https://e.com/old.png" },
            { jobId: archiveJobId("https://e.com/old.png") },
        )
        await repositories.imageAssets.register(
            new ImageAsset({
                originUrl: "https://e.com/old.png",
                createdAt: new Date(),
            }),
        )
        await eventually(() => assert.equal(asked.length, 2))
        assert.deepEqual(
            [...asked].sort((left, right) => left!.length - right!.length),
            [[1200], [160, 480, 1200]],
        )
    })
})

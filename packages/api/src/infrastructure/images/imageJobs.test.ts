import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, before, describe, test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import type { Redis } from "ioredis"
import type {
    ImageFetcher,
    ImageProcessor,
} from "../../application/images/imageArchive.js"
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

const processor: ImageProcessor = {
    async process(bytes) {
        return [
            {
                variant: "original",
                bytes,
                contentType: "image/png",
                extension: "png",
            },
        ]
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
                    pubDate: "",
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
})

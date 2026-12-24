import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import type {
    ImageFetcher,
    ImageProcessor,
} from "../../application/images/imageArchive.js"
import { ImageAsset } from "../../domain/images/imageAsset.js"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { memoryImageBucket } from "../../test/support/memoryImageArchive.js"
import { testStorage } from "../../test/support/testStorage.js"
import { quietLog, testQueues } from "../../test/support/testQueues.js"
import {
    archiveJobId,
    bullmqImageArchiveQueue,
    imageArchiveRequests,
    registerImageJobs,
} from "./imageJobs.js"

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

describe("image jobs on BullMQ", () => {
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
        const repositories = await testStorage({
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
        const jobs = (await testQueues()).instance()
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
            log: quietLog,
            settings: {
                backfillDelayMs: 50,
                backfill: { batchSize: 2, stalePendingAfterMs: 60_000 },
            },
        })
        jobs.start()
        await jobs.schedulersReady()

        const requests = imageArchiveRequests(deps, quietLog)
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

    test("an image asked for again under another use keeps its one archive job (#80 option C: no re-archive)", async () => {
        const jobs = (await testQueues()).instance()
        const queue = bullmqImageArchiveQueue(jobs)
        const url = "https://e.com/cover.png"

        await queue.enqueue([url], { uses: new Map([[url, ["artwork"]]]) })
        await queue.enqueue([url], { uses: new Map([[url, ["inline"]]]) })

        const waiting = await jobs.queue("images").getJobs(["waiting"])
        assert.deepEqual(
            waiting.map((job) => [job.id, job.data]),
            [[archiveJobId(url), { originUrl: url, uses: ["artwork"] }]],
        )
    })

    test("an empty list of uses is queued like an unknown use (#80)", async () => {
        const jobs = (await testQueues()).instance()
        const url = "https://e.com/any.png"
        await bullmqImageArchiveQueue(jobs).enqueue([url], {
            uses: new Map([[url, []]]),
        })
        const job = await jobs.queue("images").getJob(archiveJobId(url))
        assert.deepEqual(job?.data, { originUrl: url })
    })

    test("an archive job keeps the uses it was asked for; a job without uses keeps every size (#80)", async () => {
        const repositories = await testStorage()
        const fetcher: ImageFetcher = {
            async fetch(url) {
                return { bytes: Buffer.from(url), contentType: "image/png" }
            },
        }
        const jobs = (await testQueues()).instance()
        const queue = bullmqImageArchiveQueue(jobs)
        const deps = {
            ...repositories,
            fetcher,
            processor,
            bucket: memoryImageBucket(),
            queue,
            now: () => new Date(),
        }
        registerImageJobs(jobs, deps, { log: quietLog })
        jobs.start()
        asked.length = 0

        await imageArchiveRequests(deps, quietLog).request(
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

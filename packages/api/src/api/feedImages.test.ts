import assert from "node:assert/strict"
import { test } from "node:test"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import sharp from "sharp"
import { archivedImageReader } from "../application/images/archivedImages.js"
import {
    ImageRejected,
    type ImageArchiveRequests,
    type ImageFetcher,
} from "../application/images/imageArchive.js"
import { requestImageArchive } from "../application/images/requestImageArchive.js"
import { refreshSource } from "../application/sources/refreshSource.js"
import { resolveSourceLink } from "../application/sources/resolveSourceLink.js"
import { Source } from "../domain/sources/source.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import {
    bullmqImageArchiveQueue,
    registerImageJobs,
} from "../infrastructure/images/imageJobs.js"
import { createSharpImageProcessor } from "../infrastructure/images/sharpImageProcessor.js"
import { memoryImageBucket } from "../test/support/memoryImageArchive.js"
import { quietLog, testQueues } from "../test/support/testQueues.js"
import { testStorage } from "../test/support/testStorage.js"
import { testUser } from "../test/support/testUser.js"
import { feedRoutes, type FeedDeps } from "./feed.js"
import { featuresOff } from "../test/support/featuresOff.js"

/*
 * Ingest → archive → API, with the real sharp pipeline and an in-memory
 * bucket.
 */

const rssLink = "https://news.example/feed"
const userId = "ada"
const PUBLIC_BASE = "https://img.test"
const now = new Date("2026-11-23T10:00:00Z")

test("ingested Post, inline and Source images are archived and returned by the API", async (t) => {
    const png = await sharp({
        create: {
            width: 1600,
            height: 900,
            channels: 3,
            background: "#cc3366",
        },
    })
        .png()
        .toBuffer()
    const fetcher: ImageFetcher = {
        async fetch(url) {
            if (url.endsWith("/broken.png"))
                throw new ImageRejected(
                    "Content type text/html is not an image",
                )
            return { bytes: png, contentType: "image/png" }
        },
    }
    const repositories = await testStorage({
        users: [testUser(userId)],
        sources: [new Source({ rssLink, lastFetchAt: new Date(0) })],
        subscriptions: [new Subscription({ userId, rssLink })],
    })
    const bucket = memoryImageBucket()
    const archiveDeps = {
        imageAssets: repositories.imageAssets,
        fetcher,
        processor: createSharpImageProcessor(),
        bucket,
        now: () => now,
    }
    const queues = await testQueues()
    const queue = bullmqImageArchiveQueue(queues.jobs)
    const images: ImageArchiveRequests = {
        async request(originUrls) {
            await requestImageArchive(originUrls, {
                imageAssets: repositories.imageAssets,
                now: () => now,
                queue,
            })
        },
    }
    const deps: FeedDeps = {
        ...featuresOff,
        ...repositories,
        now: () => now,
        sourceLinks: { resolve: resolveSourceLink },
        feeds: {
            fetch: async () => ({
                title: "News",
                imageUrl: "https://news.example/logo.png",
                fetchedAt: now,
                items: [
                    {
                        id: "post-1",
                        title: "First",
                        link: "https://news.example/posts/1",
                        pubDate: now.toISOString(),
                        content:
                            '<p>Hi</p><img src="/media/inline.png" srcset="/media/inline@2x.png 2x"><img src="https://news.example/broken.png">',
                        contentSnippet: "Hi",
                        summary: "",
                        imageUrl: "https://news.example/thumb.png",
                    },
                ],
            }),
        },
        images,
        archivedImages: archivedImageReader(
            repositories.imageAssets,
            PUBLIC_BASE,
        ),
    }

    await refreshSource(rssLink, deps)
    await queues.work((jobs) =>
        registerImageJobs(
            jobs,
            { ...repositories, ...archiveDeps, queue },
            { log: quietLog },
        ),
    )

    const app = await createRouteTestApp(
        t,
        feedRoutes(deps, async () => userId),
    )
    const get = async (url: string) => {
        const response = await app.inject({
            method: "GET",
            url,
            cookies: { session: "token" },
        })
        assert.equal(response.statusCode, 200, response.body)
        return response.json()
    }
    async function assertArchivedImage(url: string, width: number) {
        const image = new URL(url)
        assert.equal(image.origin, PUBLIC_BASE)
        const object = bucket.objects.get(image.pathname.slice(1))
        assert.ok(object, `missing object for ${url}`)
        assert.equal(object.contentType, "image/webp")
        assert.equal((await sharp(object.bytes).metadata()).width, width)
    }

    const items = await get(
        `/feed/posts?userId=${userId}&list=subscription&rssLink=${encodeURIComponent(rssLink)}`,
    )
    assert.equal("content" in items.posts[0], false)
    const { post: item } = await get(
        `/feed/post?userId=${userId}&postId=post-1`,
    )
    assert.equal(item.imageUrl, items.posts[0].imageUrl)
    const [inline, broken] = [
        ...(item.content as string).matchAll(/<img src="([^"]+)"/g),
    ]
    assert.ok(inline?.[1])
    assert.equal(broken?.[1], "https://news.example/broken.png")
    assert.doesNotMatch(item.content, /srcset=/)

    const timeline = await get(`/feed?userId=${userId}`)
    await Promise.all([
        assertArchivedImage(item.imageUrl, 480),
        assertArchivedImage(inline[1], 1200),
        assertArchivedImage(timeline.feeds[0].imageUrl, 160),
    ])

    const toggled = await app.inject({
        method: "POST",
        url: "/feed/items/collection",
        cookies: { session: "token" },
        payload: { userId, postId: "post-1", collection: "favorite" },
    })
    assert.equal(toggled.statusCode, 200, toggled.body)
    const favorites = await get(`/feed/posts?userId=${userId}&list=favorite`)
    assert.equal(favorites.posts[0].imageUrl, item.imageUrl)
    assert.equal("archivedImage" in favorites.posts[0], false)
})

import assert from "node:assert/strict"
import { test } from "node:test"
import cookie from "@fastify/cookie"
import {
    serializerCompiler,
    validatorCompiler,
    type ZodTypeProvider,
} from "@fastify/type-provider-zod"
import Fastify from "fastify"
import sharp from "sharp"
import { archiveImage } from "../application/images/archiveImage.js"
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
import { createSharpImageProcessor } from "../infrastructure/images/sharpImageProcessor.js"
import { memoryImageBucket } from "../test/support/memoryImageArchive.js"
import { memoryRepositories } from "../test/support/memoryRepositories.js"
import { feedRoutes, type FeedDeps } from "./feed.js"

/*
 * Ingest → archive → API, with the real sharp pipeline and an in-memory
 * bucket. The queue runs each archive job inline, as a worker would.
 */

const rssLink = "https://news.example/feed"
const userId = "ada"
const PUBLIC_BASE = "https://img.test"
const now = new Date("2026-11-23T10:00:00Z")

test("ingested Post, inline and Source images are archived and returned by the API", async () => {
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
    const fetched: string[] = []
    const fetcher: ImageFetcher = {
        async fetch(url) {
            fetched.push(url)
            if (url.endsWith("/broken.png"))
                throw new ImageRejected(
                    "Content type text/html is not an image",
                )
            return { bytes: png, contentType: "image/png" }
        },
    }
    const repositories = memoryRepositories({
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
    const images: ImageArchiveRequests = {
        async request(originUrls) {
            await requestImageArchive(originUrls, {
                imageAssets: repositories.imageAssets,
                now: () => now,
                queue: {
                    async enqueue(urls) {
                        for (const url of urls)
                            await archiveImage(url, archiveDeps)
                    },
                },
            })
        },
    }
    const deps: FeedDeps = {
        ...repositories,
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

    assert.deepEqual(fetched.sort(), [
        "https://news.example/broken.png",
        "https://news.example/logo.png",
        "https://news.example/media/inline.png",
        "https://news.example/thumb.png",
    ])
    const thumb = await repositories.imageAssets.findByOriginUrl(
        "https://news.example/thumb.png",
    )
    assert.equal(thumb?.status, "ready")
    for (const key of Object.values(thumb!.variants)) {
        assert.ok(bucket.objects.has(key!), `missing ${key}`)
    }
    const variant480 = bucket.objects.get(thumb!.variants["480"]!)!
    assert.equal(variant480.contentType, "image/webp")
    assert.equal((await sharp(variant480.bytes).metadata()).width, 480)

    const app = Fastify({ logger: false }).withTypeProvider<ZodTypeProvider>()
    app.setValidatorCompiler(validatorCompiler)
    app.setSerializerCompiler(serializerCompiler)
    await app.register(cookie)
    await app.register(feedRoutes(deps, async () => userId))
    await app.ready()
    const get = async (url: string) => {
        const response = await app.inject({
            method: "GET",
            url,
            cookies: { session: "token" },
        })
        assert.equal(response.statusCode, 200, response.body)
        return response.json()
    }
    const archived = (variant: string) =>
        `${PUBLIC_BASE}/${thumb!.variants[variant as "480"]}`

    const items = await get(
        `/feed/items?userId=${userId}&rawRssLink=${encodeURIComponent(rssLink)}`,
    )
    const item = items.userPosts[0]
    assert.equal(item.imageUrl, archived("480"))
    // The inline image is the same picture, so it shares the content-hash objects.
    assert.equal(
        item.content,
        `<p>Hi</p><img src="${archived("1200")}" ><img src="https://news.example/broken.png">`,
    )

    const timeline = await get(`/feed?userId=${userId}`)
    assert.equal(timeline.feeds[0].imageUrl, archived("160"))

    const toggled = await app.inject({
        method: "POST",
        url: "/feed/items/collection",
        cookies: { session: "token" },
        payload: { userId, postId: "post-1", collection: "favorite" },
    })
    assert.equal(toggled.statusCode, 200, toggled.body)
    const favorites = await get(
        `/feed/collection?userId=${userId}&collection=favorite`,
    )
    assert.equal(favorites.userPosts[0].imageUrl, archived("480"))
    assert.equal("archivedImage" in favorites.userPosts[0], false)
    assert.match(favorites.userPosts[0].content, new RegExp(archived("1200")))

    await app.close()
})

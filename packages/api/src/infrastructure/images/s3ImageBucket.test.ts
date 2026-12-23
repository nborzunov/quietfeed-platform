import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"
import sharp from "sharp"
import { archiveImage } from "../../application/images/archiveImage.js"
import { archivedImageReader } from "../../application/images/archivedImages.js"
import type { ImageFetcher } from "../../application/images/imageArchive.js"
import {
    MINIO_PASSWORD,
    MINIO_USER,
    startMinioContainer,
    type MinioContainer,
} from "../../test/support/minioContainer.js"
import { memoryRepositories } from "../../test/support/memoryRepositories.js"
import { skipWithoutDocker } from "../../test/support/redisContainer.js"
import { IMMUTABLE_CACHE_CONTROL, S3ImageBucket } from "./s3ImageBucket.js"
import { createSharpImageProcessor } from "./sharpImageProcessor.js"

const BUCKET = "media-crawler-images"

describe("S3 image bucket on MinIO", { skip: skipWithoutDocker() }, () => {
    let minio: MinioContainer
    let bucket: S3ImageBucket

    before(async () => {
        minio = await startMinioContainer()
        await minio.createPublicBucket(BUCKET)
        bucket = new S3ImageBucket({
            bucket: BUCKET,
            region: "us-east-1",
            endpoint: minio.endpoint,
            accessKeyId: MINIO_USER,
            secretAccessKey: MINIO_PASSWORD,
            forcePathStyle: true,
        })
    })

    after(() => {
        bucket?.close()
        minio?.remove()
    })

    test("archived variants are publicly readable with immutable cache headers", async () => {
        const png = await sharp({
            create: {
                width: 800,
                height: 400,
                channels: 3,
                background: "#22aa66",
            },
        })
            .png()
            .toBuffer()
        const fetcher: ImageFetcher = {
            async fetch() {
                return { bytes: png, contentType: "image/png" }
            },
        }
        const repositories = memoryRepositories()
        const now = new Date("2026-11-23T10:00:00Z")
        const asset = await archiveImage("https://cdn.example/photo.png", {
            imageAssets: repositories.imageAssets,
            fetcher,
            processor: createSharpImageProcessor(),
            bucket,
            now: () => now,
        })
        assert.equal(asset.status, "ready")

        // Readers would use an https base; the public URL layout is the same.
        const publicBase = `${minio.endpoint}/${BUCKET}`
        for (const [variant, key] of Object.entries(asset.variants)) {
            const response = await fetch(`${publicBase}/${key}`)
            assert.equal(response.status, 200, `${variant}: ${response.status}`)
            assert.equal(
                response.headers.get("cache-control"),
                IMMUTABLE_CACHE_CONTROL,
            )
            const body = Buffer.from(await response.arrayBuffer())
            if (variant === "original") {
                assert.equal(response.headers.get("content-type"), "image/png")
                assert.deepEqual(body, png)
            } else {
                assert.equal(response.headers.get("content-type"), "image/webp")
                const width = (await sharp(body).metadata()).width
                assert.equal(width, Math.min(Number(variant), 800))
            }
        }

        const reader = archivedImageReader(
            repositories.imageAssets,
            "https://images.example/",
        )
        const archived = await reader.find(["https://cdn.example/photo.png"])
        assert.equal(
            archived.get("https://cdn.example/photo.png")?.urls["480"],
            `https://images.example/${asset.variants["480"]}`,
        )
    })

    test("objects are read back and deleted, and a missing one is no error (#80)", async () => {
        const key = "images/test/prune/original.jpg"
        await bucket.put(key, Buffer.from("legacy original"), "image/jpeg")

        assert.deepEqual(await bucket.get(key), Buffer.from("legacy original"))
        await bucket.delete([key, "images/test/prune/missing.webp"])
        assert.equal(await bucket.get(key), null)
        await bucket.delete([])
    })
})

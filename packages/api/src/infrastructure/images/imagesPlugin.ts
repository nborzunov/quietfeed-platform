import { crawlerUserAgent } from "../http/crawlerUserAgent.js"
import fp from "fastify-plugin"
import {
    archivedImageReader,
    noArchivedImages,
    type ArchivedImageReader,
} from "../../application/images/archivedImages.js"
import type { ImageArchiveRequests } from "../../application/images/imageArchive.js"
import type { Config } from "../config/configPlugin.js"
import { createGuardedImageFetcher } from "./guardedImageFetcher.js"
import {
    bullmqImageArchiveQueue,
    imageArchiveRequests,
    registerImageJobs,
} from "./imageJobs.js"
import { S3ImageBucket } from "./s3ImageBucket.js"
import { createSharpImageProcessor } from "./sharpImageProcessor.js"

export interface Images {
    /** Queues archiving at ingest; a no-op when the archive is off. */
    requests: ImageArchiveRequests
    /** Ready archives for API responses (and emails). */
    archived: ArchivedImageReader
}

declare module "fastify" {
    interface FastifyInstance {
        images: Images
    }
}

const disabled: Images = {
    requests: { async request() {} },
    archived: noArchivedImages,
}

export function imageArchiveConfigured(config: Config): boolean {
    return Boolean(config.IMAGE_BUCKET && config.IMAGE_PUBLIC_BASE_URL)
}

/**
 * Wires the permanent image archive: S3 bucket, guarded fetcher, sharp
 * pipeline, the `images` queue handlers and the daily backfill. Without bucket
 * settings it decorates no-op `app.images` and every image stays on its
 * provider URL.
 */
export const imagesPlugin = fp(
    async function imagesPlugin(fastify) {
        const config = fastify.config
        if (!imageArchiveConfigured(config)) {
            fastify.log.info(
                "image archive is off: set IMAGE_BUCKET and IMAGE_PUBLIC_BASE_URL",
            )
            fastify.decorate("images", disabled)
            return
        }
        const publicBaseUrl = config.IMAGE_PUBLIC_BASE_URL!
        if (!publicBaseUrl.startsWith("https://")) {
            fastify.log.warn(
                { publicBaseUrl },
                "IMAGE_PUBLIC_BASE_URL is not https: images are archived but readers keep provider URLs",
            )
        }
        const log = fastify.log.child({ component: "images" })
        const bucket = new S3ImageBucket({
            bucket: config.IMAGE_BUCKET!,
            region: config.IMAGE_BUCKET_REGION,
            endpoint: config.IMAGE_BUCKET_ENDPOINT,
            accessKeyId: config.IMAGE_BUCKET_ACCESS_KEY_ID,
            secretAccessKey: config.IMAGE_BUCKET_SECRET_ACCESS_KEY,
            forcePathStyle: config.IMAGE_BUCKET_FORCE_PATH_STYLE === "true",
        })
        const fetcher = createGuardedImageFetcher({
            userAgent: crawlerUserAgent(config.WEB_ORIGIN),
        })
        const { imageAssets, posts, sources } = fastify.repositories
        const now = () => new Date()
        const queue = bullmqImageArchiveQueue(fastify.jobs)

        registerImageJobs(
            fastify.jobs,
            {
                imageAssets,
                posts,
                sources,
                fetcher,
                processor: createSharpImageProcessor(),
                bucket,
                queue,
                now,
            },
            { log },
        )
        fastify.decorate("images", {
            requests: imageArchiveRequests({ imageAssets, queue, now }, log),
            archived: archivedImageReader(imageAssets, publicBaseUrl),
        })
        fastify.addHook("onClose", async () => {
            // This hook runs before the queue plugin's; let archive jobs drain first.
            await fastify.jobs.close()
            await fetcher.close()
            bucket.close()
        })
    },
    { name: "images", dependencies: ["config", "repositories", "jobs"] },
)

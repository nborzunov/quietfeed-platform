import { ImageAsset } from "../../domain/images/imageAsset.js"
import type { ImageAssetRepository } from "../../domain/images/imageAssetRepository.js"
import { archivableImageUrl } from "../../domain/images/imageOrigins.js"
import { imageSizesFor } from "../../domain/images/imageSizes.js"
import type { ImageArchiveOptions, ImageArchiveQueue } from "./imageArchive.js"

export interface RequestImageArchiveDeps {
    imageAssets: ImageAssetRepository
    queue: ImageArchiveQueue
    now: () => Date
}

/**
 * Registers a pending asset for each new image URL and queues the ones not yet
 * archived. Ready and failed assets are left alone, so asking again is cheap.
 * Registering first lets the backfill re-queue images whose job was lost
 * (for example while Redis was down). Returns the URLs it queued.
 */
export async function requestImageArchive(
    originUrls: readonly string[],
    deps: RequestImageArchiveDeps,
    options: ImageArchiveOptions = {},
): Promise<string[]> {
    const urls = [
        ...new Set(originUrls.flatMap((url) => archivableImageUrl(url) ?? [])),
    ]
    if (urls.length === 0) return []

    const existing = await deps.imageAssets.findByOriginUrls(urls)
    const inserted = await deps.imageAssets.registerMany(
        urls
            .filter((url) => !existing.has(url))
            .map(
                (originUrl) =>
                    new ImageAsset({ originUrl, createdAt: deps.now() }),
            ),
    )
    const queued = urls.filter((url) => {
        const asset = existing.get(url) ?? inserted.get(url)
        if (asset?.status === "pending") return true
        // A ready image asked for a use whose sizes it lacks gets them
        // (review round 1, #80); an image of unknown use asks for nothing.
        const uses = options.uses?.get(url)
        return (
            asset?.status === "ready" &&
            uses !== undefined &&
            asset.lacks(imageSizesFor(uses))
        )
    })
    if (queued.length > 0) await deps.queue.enqueue(queued, options)
    return queued
}

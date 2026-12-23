import { ImageAsset } from "../../domain/images/imageAsset.js"
import type { ImageAssetRepository } from "../../domain/images/imageAssetRepository.js"
import { archivableImageUrl } from "../../domain/images/imageOrigins.js"
import type { ImageArchiveOptions, ImageArchiveQueue } from "./imageArchive.js"

export interface RequestImageArchiveDeps {
    imageAssets: ImageAssetRepository
    queue: ImageArchiveQueue
    now: () => Date
}

/**
 * Registers a pending asset for each new image URL and queues the ones not yet
 * archived. Ready and failed assets are left alone whatever use asks (#80: an
 * image keeps the sizes of its first archive), so asking again is cheap.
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
    const queued = urls.filter(
        (url) => (existing.get(url) ?? inserted.get(url))?.status === "pending",
    )
    if (queued.length > 0) await deps.queue.enqueue(queued, options)
    return queued
}

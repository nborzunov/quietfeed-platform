import { ImageAsset } from "../../domain/images/imageAsset.js"
import type { ImageAssetRepository } from "../../domain/images/imageAssetRepository.js"
import { archivableImageUrl } from "../../domain/images/imageOrigins.js"
import type { ImageArchiveQueue } from "./imageArchive.js"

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
): Promise<string[]> {
    const urls = [
        ...new Set(originUrls.flatMap((url) => archivableImageUrl(url) ?? [])),
    ]
    if (urls.length === 0) return []

    const existing = await deps.imageAssets.findByOriginUrls(urls)
    const queued: string[] = []
    for (const url of urls) {
        const asset = existing.get(url)
        if (asset?.status === "ready" || asset?.status === "failed") continue
        if (!asset) {
            await deps.imageAssets.register(
                new ImageAsset({ originUrl: url, createdAt: deps.now() }),
            )
        }
        queued.push(url)
    }
    if (queued.length > 0) await deps.queue.enqueue(queued)
    return queued
}

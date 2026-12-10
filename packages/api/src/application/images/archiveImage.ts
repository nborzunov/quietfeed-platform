import { createHash } from "node:crypto"
import {
    ImageAsset,
    type ImageVariant,
} from "../../domain/images/imageAsset.js"
import type { ImageAssetRepository } from "../../domain/images/imageAssetRepository.js"
import { imageSizesFor, type ImageUse } from "../../domain/images/imageSizes.js"
import {
    imageObjectKey,
    ImageRejected,
    type ImageBucket,
    type ImageFetcher,
    type ImageProcessor,
} from "./imageArchive.js"

export interface ArchiveImageDeps {
    imageAssets: ImageAssetRepository
    fetcher: ImageFetcher
    processor: ImageProcessor
    bucket: ImageBucket
    now: () => Date
}

function errorMessage(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error)
    return message.slice(0, 500)
}

/**
 * Fetches one provider image, stores its variants under content-hash keys
 * and marks the asset ready. Idempotent: a ready asset that has every size
 * its `uses` need is returned untouched, and re-running after a crash
 * rewrites the same objects.
 *
 * Only the sizes its `uses` need are stored (every size when no use is
 * known), and sizes the image is no wider than share one file (#80). A ready
 * asset asked for a use whose sizes it lacks is fetched again and gets them,
 * keeping the sizes it has (review round 1); with no use given it is left
 * alone.
 *
 * A permanent refusal (`ImageRejected`) marks the asset failed and resolves, so
 * the job is not retried. Any other error also records the failure, then
 * rethrows so the queue retries with backoff; readers use the provider URL
 * until the asset is ready. A ready asset stays ready when adding sizes fails.
 */
export async function archiveImage(
    originUrl: string,
    deps: ArchiveImageDeps,
    options: { signal?: AbortSignal; uses?: readonly ImageUse[] } = {},
): Promise<ImageAsset> {
    const { asset } = await deps.imageAssets.register(
        new ImageAsset({ originUrl, createdAt: deps.now() }),
    )
    const requested = imageSizesFor(options.uses ?? [])
    const wasReady = asset.status === "ready"
    if (wasReady && (!options.uses || !asset.lacks(requested))) return asset
    const sizes = wasReady
        ? imageSizesFor([]).filter(
              (size) =>
                  requested.includes(size) || asset.storedSizes.includes(size),
          )
        : requested

    const attempt = asset.recordAttempt(deps.now())
    await deps.imageAssets.save(attempt)
    try {
        const fetched = await deps.fetcher.fetch(attempt.originUrl, options)
        const files = await deps.processor.process(fetched.bytes, sizes)
        const contentHash = createHash("sha256")
            .update(fetched.bytes)
            .digest("hex")
        const variants: Partial<Record<ImageVariant, string>> = {}
        for (const file of files) {
            const key = imageObjectKey(
                contentHash,
                file.variant,
                file.extension,
            )
            await deps.bucket.put(key, file.bytes, file.contentType)
            const served: ImageVariant[] = file.sizes?.map(
                (size) => `${size}` as const,
            ) ?? [file.variant]
            for (const variant of served) variants[variant] = key
        }
        // A job for another use of the same image may have finished meanwhile:
        // keep the sizes it stored from the same bytes.
        const current = await deps.imageAssets.findByOriginUrl(originUrl)
        const merged =
            current?.status === "ready" && current.contentHash === contentHash
                ? { ...current.variants, ...variants }
                : variants
        const ready = attempt.markReady(deps.now(), {
            contentHash,
            variants: merged,
        })
        await deps.imageAssets.save(ready)
        return ready
    } catch (error) {
        if (wasReady) {
            if (error instanceof ImageRejected) return attempt
            throw error
        }
        const failed = attempt.markFailed(deps.now(), errorMessage(error))
        await deps.imageAssets.save(failed)
        if (error instanceof ImageRejected) return failed
        throw error
    }
}

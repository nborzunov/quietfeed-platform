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
 * Fetches one provider image once, stores its variants under content-hash
 * keys and marks the asset ready. Idempotent: a ready asset is returned
 * untouched whatever its `uses`, and re-running after a crash rewrites the
 * same objects.
 *
 * Only the sizes its `uses` need are stored (every size when no use is known),
 * and sizes the image is no wider than share one file (#80). An image is never
 * archived again to add sizes: one later shown another way serves the nearest
 * size it has (`archivedUrlFor`).
 *
 * A permanent refusal (`ImageRejected`) marks the asset failed and resolves, so
 * the job is not retried. Any other error also records the failure, then
 * rethrows so the queue retries with backoff; readers use the provider URL
 * until the asset is ready.
 */
export async function archiveImage(
    originUrl: string,
    deps: ArchiveImageDeps,
    options: { signal?: AbortSignal; uses?: readonly ImageUse[] } = {},
): Promise<ImageAsset> {
    const { asset } = await deps.imageAssets.register(
        new ImageAsset({ originUrl, createdAt: deps.now() }),
    )
    if (asset.status === "ready") return asset
    const sizes = imageSizesFor(options.uses ?? [])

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
        const ready = attempt.markReady(deps.now(), { contentHash, variants })
        await deps.imageAssets.save(ready)
        return ready
    } catch (error) {
        const failed = attempt.markFailed(deps.now(), errorMessage(error))
        await deps.imageAssets.save(failed)
        if (error instanceof ImageRejected) return failed
        throw error
    }
}

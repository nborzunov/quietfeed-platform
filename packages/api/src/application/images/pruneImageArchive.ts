import { createHash } from "node:crypto"
import type { ImageAssetRepository } from "../../domain/images/imageAssetRepository.js"
import type { PrunableImageBucket } from "./imageArchive.js"

export interface PruneImageArchiveDeps {
    imageAssets: ImageAssetRepository
    bucket: PrunableImageBucket
    now: () => Date
}

/**
 * The one-off cleanup of archives stored before #80. First every ready asset
 * whose copies repeat a smaller one (a 320 px thumbnail's "480" and "1200"
 * copies) points those sizes at the smaller copy, and the repeated objects
 * are queued for deletion. Then every queued object (the originals migration
 * 0015 queued, and these) is deleted from the bucket unless an asset still
 * lists its key (identical bytes share keys), and forgotten.
 *
 * Safe to repeat and to stop at any point: a folded asset has nothing left to
 * fold, objects are queued before the asset stops listing them, and deleting
 * an object that is already gone is not an error.
 */
export async function pruneImageArchive(
    deps: PruneImageArchiveDeps,
    options: { pageSize?: number } = {},
): Promise<{ folded: number; deleted: number }> {
    const limit = options.pageSize ?? 100
    let folded = 0
    let after: string | undefined
    do {
        const page = await deps.imageAssets.listReady({ after, limit })
        for (const asset of page.assets) {
            const keys = [...new Set(Object.values(asset.variants))]
            if (keys.length < 2) continue
            const digests = new Map<string, string>()
            for (const key of keys) {
                const bytes = await deps.bucket.get(key)
                if (bytes)
                    digests.set(
                        key,
                        createHash("sha256").update(bytes).digest("hex"),
                    )
            }
            const result = asset.foldDuplicates(digests, deps.now())
            if (result.released.length === 0) continue
            await deps.imageAssets.queueObjectDeletions(result.released)
            await deps.imageAssets.save(result.asset)
            folded += 1
        }
        after = page.next
    } while (after !== undefined)

    let deleted = 0
    for (;;) {
        const queued = await deps.imageAssets.listObjectDeletions(limit)
        if (queued.length === 0) break
        const unused = queued.filter((row) => !row.inUse).map((row) => row.key)
        if (unused.length > 0) await deps.bucket.delete(unused)
        await deps.imageAssets.forgetObjectDeletions(
            queued.map((row) => row.key),
        )
        deleted += unused.length
    }
    return { folded, deleted }
}

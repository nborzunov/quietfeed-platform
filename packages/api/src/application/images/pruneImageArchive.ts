import { createHash } from "node:crypto"
import type { ImageAssetRepository } from "../../domain/images/imageAssetRepository.js"
import type { PrunableImageBucket } from "./imageArchive.js"

export interface PruneImageArchiveDeps {
    imageAssets: ImageAssetRepository
    bucket: PrunableImageBucket
    now: () => Date
}

/**
 * The one-off cleanup of archives stored before #80.
 *
 * First, every ready asset loses any `original` entry (migration 0015 strips
 * them once; an instance from before #80 may write more during a rolling
 * deploy), whose key is queued for deletion, and every size whose copy repeats
 * a smaller one is pointed at the smaller copy. The repeated objects stay in
 * the bucket: their URLs were already sent in emails, Digests and cached API
 * responses. Originals never were (readers always preferred the 1200 copy).
 *
 * Then queued objects are claimed (taken off the queue, skipping keys an
 * asset lists) and deleted from the bucket. When the bucket refuses, the
 * claimed keys go back on the queue and the error is thrown.
 *
 * Safe to repeat and to stop at any point.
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
        for (const listed of page.assets) {
            const { asset, original } = listed.withoutOriginal(deps.now())
            const keys = [...new Set(Object.values(asset.variants))]
            const digests = new Map<string, string>()
            if (keys.length > 1) {
                for (const key of keys) {
                    if (!key) continue
                    const bytes = await deps.bucket.get(key)
                    if (bytes)
                        digests.set(
                            key,
                            createHash("sha256").update(bytes).digest("hex"),
                        )
                }
            }
            const result = asset.foldDuplicates(digests, deps.now())
            if (result.released.length === 0 && result.asset === listed)
                continue
            if (original)
                await deps.imageAssets.queueObjectDeletions([original])
            await deps.imageAssets.save(result.asset)
            if (result.released.length > 0) folded += 1
        }
        after = page.next
    } while (after !== undefined)

    let deleted = 0
    for (;;) {
        const claimed = await deps.imageAssets.claimObjectDeletions(limit)
        if (claimed.length === 0) break
        const unused = claimed.filter((row) => !row.inUse).map((row) => row.key)
        if (unused.length === 0) continue
        try {
            await deps.bucket.delete(unused)
        } catch (error) {
            await deps.imageAssets.queueObjectDeletions(unused)
            throw error
        }
        deleted += unused.length
    }
    return { folded, deleted }
}

import { createHash, randomUUID } from "node:crypto"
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
 * Then queued objects are claimed (keys an asset lists are only taken off
 * the queue) and deleted from the bucket; a key leaves the queue only after
 * its object is deleted. When the bucket refuses, the error is thrown and the
 * claimed keys stay queued.
 *
 * Safe to repeat and to stop at any point: a run that stops between claiming
 * keys and deleting them leaves them queued for the next run.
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
    const run = randomUUID()
    for (;;) {
        const claimed = await deps.imageAssets.claimObjectDeletions(limit, run)
        if (claimed.length === 0) break
        const unused = claimed.filter((row) => !row.inUse).map((row) => row.key)
        if (unused.length === 0) continue
        await deps.bucket.delete(unused)
        await deps.imageAssets.finishObjectDeletions(unused)
        deleted += unused.length
    }
    return { folded, deleted }
}

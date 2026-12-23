import type { ImageAsset, ImageAssetStatus } from "./imageAsset.js"

/** Assets are keyed by origin URL (stored as its SHA-256 hash). */
export interface ImageAssetRepository {
    findByOriginUrl(originUrl: string): Promise<ImageAsset | null>
    findByOriginUrls(originUrls: string[]): Promise<Map<string, ImageAsset>>
    /** Inserts a pending asset unless one exists for the URL; returns the stored asset and whether it was created. */
    register(
        asset: ImageAsset,
    ): Promise<{ asset: ImageAsset; created: boolean }>
    registerMany(
        assets: readonly ImageAsset[],
    ): Promise<Map<string, ImageAsset>>
    save(asset: ImageAsset): Promise<void>
    /** Oldest-updated first, for retries and backfill. */
    listByStatus(
        status: ImageAssetStatus,
        input: { updatedBefore: Date; limit: number },
    ): Promise<ImageAsset[]>
    /** Ready assets in a stable order, a page at a time; `next` continues after the page. */
    listReady(page: {
        after?: string
        limit: number
    }): Promise<{ assets: ImageAsset[]; next?: string }>
    /** Remembers bucket objects to delete (#80); a key already queued stays once. */
    queueObjectDeletions(keys: readonly string[]): Promise<void>
    /**
     * Claims up to `limit` queued keys for run `run` in one step, each saying
     * whether an asset lists it. Keys an asset lists leave the queue; the
     * caller deletes the others from the bucket, then calls
     * `finishObjectDeletions`. Claimed keys stay queued until then, so a run
     * that stops part-way loses none: any other run (or a call without `run`)
     * claims them again, while `run` does not claim its own twice. `save`
     * takes the keys of the asset it saves off the queue in the same step, so
     * a key is not claimed once an asset lists it. Empty once the queue is.
     */
    claimObjectDeletions(
        limit: number,
        run?: string,
    ): Promise<{ key: string; inUse: boolean }[]>
    /** Takes keys deleted from the bucket off the queue (#80). */
    finishObjectDeletions(keys: readonly string[]): Promise<void>
}

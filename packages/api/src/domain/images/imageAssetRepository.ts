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
}

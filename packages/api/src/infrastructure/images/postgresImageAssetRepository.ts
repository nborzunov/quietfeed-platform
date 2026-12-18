import { createHash } from "node:crypto"
import { and, asc, eq, inArray, lt } from "drizzle-orm"
import {
    ImageAsset,
    type ImageAssetStatus,
    type ImageVariant,
} from "../../domain/images/imageAsset.js"
import type { ImageAssetRepository } from "../../domain/images/imageAssetRepository.js"
import { batches } from "../db/batches.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { imageAssets } from "../db/schema.js"

/** SHA-256 hex of an origin URL: the `image_assets` primary key. */
export function originUrlHash(originUrl: string): string {
    return createHash("sha256").update(originUrl.trim()).digest("hex")
}

function toAsset(row: typeof imageAssets.$inferSelect): ImageAsset {
    return new ImageAsset({
        originUrl: row.originUrl,
        status: row.status as ImageAssetStatus,
        contentHash: row.contentHash ?? undefined,
        variants: row.variants as Partial<Record<ImageVariant, string>>,
        attempts: row.attempts,
        lastError: row.lastError ?? undefined,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    })
}

function toRow(asset: ImageAsset): typeof imageAssets.$inferInsert {
    return {
        originUrlHash: originUrlHash(asset.originUrl),
        originUrl: asset.originUrl,
        status: asset.status,
        contentHash: asset.contentHash ?? null,
        variants: asset.variants,
        attempts: asset.attempts,
        lastError: asset.lastError ?? null,
        createdAt: asset.createdAt,
        updatedAt: asset.updatedAt,
    }
}

export class PostgresImageAssetRepository implements ImageAssetRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async findByOriginUrl(originUrl: string): Promise<ImageAsset | null> {
        const rows = await this.database.current
            .select()
            .from(imageAssets)
            .where(eq(imageAssets.originUrlHash, originUrlHash(originUrl)))
            .limit(1)
        const row = rows[0]
        if (!row) return null
        return toAsset(row)
    }

    async findByOriginUrls(
        originUrls: string[],
    ): Promise<Map<string, ImageAsset>> {
        const result = new Map<string, ImageAsset>()
        // A finished load of a huge Source asks for all its thumbnails:
        // batches keep each query under PostgreSQL's 65,535 bind parameters.
        for (const batch of batches(originUrls)) {
            const rows = await this.database.current
                .select()
                .from(imageAssets)
                .where(
                    inArray(
                        imageAssets.originUrlHash,
                        batch.map(originUrlHash),
                    ),
                )
            for (const row of rows) result.set(row.originUrl, toAsset(row))
        }
        return result
    }

    async register(
        asset: ImageAsset,
    ): Promise<{ asset: ImageAsset; created: boolean }> {
        const inserted = await this.database.current
            .insert(imageAssets)
            .values(toRow(asset))
            .onConflictDoNothing()
            .returning()
        if (inserted[0]) return { asset: toAsset(inserted[0]), created: true }
        const existing = await this.findByOriginUrl(asset.originUrl)
        if (!existing)
            throw new Error("Image asset conflicted but none was found")
        return { asset: existing, created: false }
    }

    async registerMany(
        input: readonly ImageAsset[],
    ): Promise<Map<string, ImageAsset>> {
        const result = new Map<string, ImageAsset>()
        for (const batch of batches(input)) {
            const inserted = await this.database.current
                .insert(imageAssets)
                .values(batch.map(toRow))
                .onConflictDoNothing()
                .returning()
            for (const row of inserted) result.set(row.originUrl, toAsset(row))
            const missing = batch.filter(
                (asset) => !result.has(asset.originUrl),
            )
            const existing = await this.findByOriginUrls(
                missing.map((asset) => asset.originUrl),
            )
            for (const asset of missing) {
                const stored = existing.get(asset.originUrl)
                if (!stored)
                    throw new Error("Image asset conflicted but none was found")
                result.set(asset.originUrl, stored)
            }
        }
        return result
    }

    async save(asset: ImageAsset): Promise<void> {
        await this.database.current
            .update(imageAssets)
            .set({
                status: asset.status,
                contentHash: asset.contentHash ?? null,
                variants: asset.variants,
                attempts: asset.attempts,
                lastError: asset.lastError ?? null,
                updatedAt: asset.updatedAt,
            })
            .where(
                eq(imageAssets.originUrlHash, originUrlHash(asset.originUrl)),
            )
    }

    async listByStatus(
        status: ImageAssetStatus,
        input: { updatedBefore: Date; limit: number },
    ): Promise<ImageAsset[]> {
        const rows = await this.database.current
            .select()
            .from(imageAssets)
            .where(
                and(
                    eq(imageAssets.status, status),
                    lt(imageAssets.updatedAt, input.updatedBefore),
                ),
            )
            .orderBy(asc(imageAssets.updatedAt))
            .limit(input.limit)
        return rows.map(toAsset)
    }
}

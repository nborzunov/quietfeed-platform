import { createHash } from "node:crypto"
import { and, asc, eq, gt, inArray, lt, sql } from "drizzle-orm"
import {
    ImageAsset,
    type ImageAssetStatus,
    type ImageVariant,
} from "../../domain/images/imageAsset.js"
import type { ImageAssetRepository } from "../../domain/images/imageAssetRepository.js"
import { batches } from "../db/batches.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { imageAssets, imageObjectDeletions } from "../db/schema.js"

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

    /** Pages by primary key; the cursor is the last row's origin URL hash. */
    async listReady(page: {
        after?: string
        limit: number
    }): Promise<{ assets: ImageAsset[]; next?: string }> {
        const rows = await this.database.current
            .select()
            .from(imageAssets)
            .where(
                and(
                    eq(imageAssets.status, "ready"),
                    page.after === undefined
                        ? undefined
                        : gt(imageAssets.originUrlHash, page.after),
                ),
            )
            .orderBy(asc(imageAssets.originUrlHash))
            .limit(page.limit + 1)
        const assets = rows.slice(0, page.limit)
        const last = assets.at(-1)
        return rows.length > page.limit && last
            ? { assets: assets.map(toAsset), next: last.originUrlHash }
            : { assets: assets.map(toAsset) }
    }

    async queueObjectDeletions(keys: readonly string[]): Promise<void> {
        for (const batch of batches(keys)) {
            await this.database.current
                .insert(imageObjectDeletions)
                .values(batch.map((key) => ({ key })))
                .onConflictDoNothing()
        }
    }

    async listObjectDeletions(
        limit: number,
    ): Promise<{ key: string; inUse: boolean }[]> {
        const result = await this.database.current.execute<{
            key: string
            in_use: boolean
        }>(sql`
            with page as (
                select key, created_at from image_object_deletions
                order by created_at, key
                limit ${limit}
            )
            -- An uncorrelated IN: one pass over the assets per page.
            select page.key, page.key in (
                select v.value from image_assets a
                cross join jsonb_each_text(a.variants) v
            ) as in_use
            from page
            order by page.created_at, page.key
        `)
        return result.rows.map((row) => ({ key: row.key, inUse: row.in_use }))
    }

    async forgetObjectDeletions(keys: readonly string[]): Promise<void> {
        for (const batch of batches(keys)) {
            await this.database.current
                .delete(imageObjectDeletions)
                .where(inArray(imageObjectDeletions.key, batch))
        }
    }
}

import type { ImageAssetRepository } from "../../domain/images/imageAssetRepository.js"
import {
    imageUses,
    postImageOrigins,
    sourceImageOrigins,
} from "../../domain/images/imageOrigins.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { ImageArchiveQueue } from "./imageArchive.js"
import { requestImageArchive } from "./requestImageArchive.js"

/**
 * Where a backfill run continues. A run starts with `{ phase: "sources" }`
 * (Source images and pending assets whose job was lost), then pages through
 * Posts by id.
 */
export type BackfillCursor =
    { phase: "sources" } | { phase: "posts"; afterPostId?: string }

export interface BackfillImagesDeps {
    posts: PostRepository
    sources: SourceRepository
    imageAssets: ImageAssetRepository
    queue: ImageArchiveQueue
    now: () => Date
}

export interface BackfillOptions {
    /** Posts per step. */
    batchSize: number
    /** Pending assets untouched for this long are queued again. */
    stalePendingAfterMs: number
}

export const DEFAULT_BACKFILL_OPTIONS: BackfillOptions = {
    batchSize: 100,
    stalePendingAfterMs: 60 * 60 * 1000,
}

/**
 * One bounded step of the image backfill: queues archive jobs for images that
 * have no ready or failed asset and returns the cursor of the next step, or null
 * when the run is done. Safe to repeat from any cursor: queuing is idempotent.
 */
export async function backfillImages(
    cursor: BackfillCursor,
    deps: BackfillImagesDeps,
    options: BackfillOptions = DEFAULT_BACKFILL_OPTIONS,
): Promise<{ queued: number; next: BackfillCursor | null }> {
    if (cursor.phase === "sources") {
        const sources = await deps.sources.list()
        const stale = await deps.imageAssets.listByStatus("pending", {
            updatedBefore: new Date(
                deps.now().getTime() - options.stalePendingAfterMs,
            ),
            limit: options.batchSize * 10,
        })
        // A lost job's image has no recorded use: it keeps every size.
        const queued = await requestImageArchive(
            [
                ...sources.flatMap(sourceImageOrigins),
                ...stale.map((asset) => asset.originUrl),
            ],
            deps,
            { uses: imageUses({ sources }) },
        )
        return { queued: queued.length, next: { phase: "posts" } }
    }

    const posts = await deps.posts.listAfter(
        cursor.afterPostId,
        options.batchSize,
    )
    const queued = await requestImageArchive(
        posts.flatMap(postImageOrigins),
        deps,
        { uses: imageUses({ posts }) },
    )
    const last = posts.at(-1)
    if (!last || posts.length < options.batchSize)
        return { queued: queued.length, next: null }
    return {
        queued: queued.length,
        next: { phase: "posts", afterPostId: last.id },
    }
}

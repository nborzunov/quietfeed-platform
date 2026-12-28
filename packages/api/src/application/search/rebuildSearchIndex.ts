import type { Post } from "../../domain/posts/post.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import type { SearchChangeRepository } from "../../domain/search/searchChangeRepository.js"

/** A new index next to the live one. The sync job writes to both once it exists. */
export interface SearchIndexBuild {
    /** Starts an empty index, instead of one an earlier rebuild left unfinished. */
    startBuilding(): Promise<void>
    /** Adds the Posts the new index doesn't have yet; returns the ids it refused. */
    addToBuilding(posts: Post[]): Promise<string[]>
    removeFromBuilding(postIds: string[]): Promise<void>
    /** Readers search the new index from here on, and the old one goes. */
    finishBuilding(): Promise<void>
}

export interface RebuildDeps {
    changes: Pick<SearchChangeRepository, "retryRejected">
    posts: Pick<PostRepository, "listAfter" | "existingIds">
    index: SearchIndexBuild
    /** One rebuild at a time, across every process. */
    exclusively: <T>(work: () => Promise<T>) => Promise<T>
    batchSize?: number
}

/**
 * Builds the search index again from PostgreSQL while the app runs, then
 * switches readers to it. One that stops anywhere changes nothing readers see;
 * running it again starts over. The first index is built the same way.
 */
export function rebuildSearchIndex({
    changes,
    posts,
    index,
    exclusively,
    batchSize = 500,
}: RebuildDeps): Promise<{ indexed: number; refused: string[] }> {
    return exclusively(async () => {
        await index.startBuilding()
        const refused: string[] = []
        let read = 0
        let after: string | undefined
        for (;;) {
            const batch = await posts.listAfter(after, batchSize)
            if (batch.length === 0) break
            after = batch.at(-1)!.id
            read += batch.length
            refused.push(...(await index.addToBuilding(batch)))
            // One erased since it was read would come back with this batch. One
            // erased from here on is the sync job's.
            const ids = batch.map(({ id }) => id)
            const existing = await posts.existingIds(ids)
            const gone = ids.filter((id) => !existing.has(id))
            read -= gone.length
            if (gone.length > 0) await index.removeFromBuilding(gone)
        }
        await index.finishBuilding()
        // The new index may accept what the old one refused.
        await changes.retryRejected()
        return { indexed: read - refused.length, refused }
    })
}

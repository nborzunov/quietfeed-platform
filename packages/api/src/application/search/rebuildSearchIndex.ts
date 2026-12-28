import { setTimeout as sleep } from "node:timers/promises"
import type { Post } from "../../domain/posts/post.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import { SearchUnavailable } from "../../domain/search/postSearchIndex.js"
import type { SearchChangeRepository } from "./searchChangeRepository.js"

/** A new index next to the live one. The sync job writes to both once it exists. */
export interface SearchIndexBuild {
    /** Starts an empty index, instead of one an earlier rebuild left unfinished. */
    startBuilding(): Promise<void>
    /** Adds the Posts the new index doesn't have yet; returns the ids it refused. */
    addToBuilding(posts: Post[]): Promise<string[]>
    removeFromBuilding(postIds: string[]): Promise<void>
    /**
     * Removes the unfinished index, so that nothing writes to it any more. One
     * that readers search by now stays.
     */
    abandonBuilding(): Promise<void>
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
    wait?: (ms: number) => Promise<unknown>
}

/** How long to wait before each next try: about a minute in all. */
const RETRY_AFTER_MS = [1_000, 5_000, 15_000, 40_000]

/**
 * Builds the search index again from PostgreSQL while the app runs, then
 * switches readers to it. It waits out a short outage. One that gives up or
 * stops anywhere changes nothing readers see; running it again starts over. The first index is built the same way.
 */
export function rebuildSearchIndex({
    changes,
    posts,
    index,
    exclusively,
    batchSize = 500,
    wait = sleep,
}: RebuildDeps): Promise<{ indexed: number; refused: string[] }> {
    /** For steps that may run twice. */
    const patiently = async <T>(step: () => Promise<T>): Promise<T> => {
        for (const ms of RETRY_AFTER_MS)
            try {
                return await step()
            } catch (error) {
                if (!(error instanceof SearchUnavailable)) throw error
                await wait(ms)
            }
        return step()
    }
    const build = async () => {
        // Tried once: a second try could leave two unfinished indexes.
        await index.startBuilding()
        const refused: string[] = []
        let read = 0
        let after: string | undefined
        for (;;) {
            const batch = await posts.listAfter(after, batchSize)
            if (batch.length === 0) break
            after = batch.at(-1)!.id
            read += batch.length
            refused.push(...(await patiently(() => index.addToBuilding(batch))))
            // One erased since it was read would come back with this batch. One
            // erased from here on is the sync job's.
            const ids = batch.map(({ id }) => id)
            const existing = await posts.existingIds(ids)
            const gone = ids.filter((id) => !existing.has(id))
            read -= gone.length
            if (gone.length > 0)
                await patiently(() => index.removeFromBuilding(gone))
        }
        await index.finishBuilding()
        // The new index may accept what the old one refused.
        await changes.retryRejected()
        return { indexed: read - refused.length, refused }
    }
    return exclusively(async () => {
        try {
            return await build()
        } catch (error) {
            try {
                await patiently(() => index.abandonBuilding())
            } catch {
                throw new Error(
                    "The rebuild failed and its unfinished index is still there: changes are written to both until you run the rebuild again",
                    { cause: error },
                )
            }
            throw error
        }
    })
}

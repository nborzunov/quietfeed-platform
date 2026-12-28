import type { Post } from "../../domain/posts/post.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import { SearchUnavailable } from "../../domain/search/postSearchIndex.js"
import type { SearchChangeRepository } from "./searchChangeRepository.js"

/** The Post as it is now, or no Post when it is gone and its copy must go too. */
export type PostCopy = { postId: string; revision: number; post?: Post }

/** `refused`: its content can't be indexed. `later`: the index was just replaced. */
export type CopyOutcome = "written" | "refused" | "later"

export interface PostCopies {
    /**
     * Brings the copies in every index up to date, never replacing a newer
     * revision; one outcome per copy, in order. Throws `SearchUnavailable`.
     */
    write(copies: PostCopy[]): Promise<CopyOutcome[]>
    /**
     * Whether the index readers search was built with this version's text
     * rules. Throws `SearchUnavailable` when there is none or it can't answer.
     */
    state(): Promise<"current" | "outdated">
}

export interface SearchSyncDeps {
    changes: SearchChangeRepository
    posts: Pick<PostRepository, "listByIds">
    copies: PostCopies
    log: { warn(details: object, message: string): void }
}

const BATCH_SIZE = 200
export const SEARCH_SYNC_BUDGET_MS = 30_000

/**
 * Sends waiting changes to the search index until none is left, the time is up
 * or `signal` aborts. A change is only forgotten once every index has it, so
 * nothing is lost when a run stops anywhere; the next run continues. An outage
 * ends the run without an error: `unavailable` says why.
 */
export async function syncSearchIndex(
    { changes, posts, copies, log }: SearchSyncDeps,
    options: { signal?: AbortSignal; budgetMs?: number } = {},
): Promise<{ written: number; refused: number; unavailable?: string }> {
    const deadline = Date.now() + (options.budgetMs ?? SEARCH_SYNC_BUDGET_MS)
    const total = { written: 0, refused: 0 }
    while (!options.signal?.aborted && Date.now() < deadline) {
        const waiting = await changes.waiting(BATCH_SIZE)
        if (waiting.length === 0) break
        // After the changes: a Post that changes from here on is recorded again.
        const stored = new Map(
            (await posts.listByIds(waiting.map(({ postId }) => postId))).map(
                (post) => [post.id, post],
            ),
        )
        let outcomes: CopyOutcome[]
        try {
            outcomes = await copies.write(
                waiting.map(({ postId, revision }) => ({
                    postId,
                    revision,
                    post: stored.get(postId),
                })),
            )
        } catch (error) {
            if (!(error instanceof SearchUnavailable)) throw error
            return { ...total, unavailable: error.message }
        }
        const having = (outcome: CopyOutcome) =>
            waiting.filter((_, index) => outcomes[index] === outcome)
        const written = having("written")
        const refused = having("refused")
        await changes.forget(written)
        await changes.reject(refused)
        for (const { postId } of refused)
            log.warn({ postId }, "search refused a Post")
        total.written += written.length
        total.refused += refused.length
        // The rest waits for the next run instead of being tried in a loop.
        if (written.length + refused.length < waiting.length) break
    }
    return total
}

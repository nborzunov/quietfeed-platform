import type { Post } from "./post.js"

/**
 * The Posts a read of a feed keeps when it lists more than `cap` items: the
 * newest by publication date, then the undated ones in their feed order (a
 * feed with no dates keeps its first items). Dated items published at the
 * same moment keep their feed order. The rule is stable, so the same feed
 * always keeps the same Posts and the ones left out are always the oldest:
 * a later read never finds them as new. A crawl (`refreshSource`) and the
 * Older Posts load (`SourceHistory.takePage`) both keep Posts by it. Returns
 * the kept Posts in their feed order.
 */
export function newestPosts<P extends Pick<Post, "publishedAt">>(
    posts: readonly P[],
    cap: number,
): P[] {
    if (posts.length <= cap) return [...posts]
    const ranked = posts
        .map((post, index) => ({ post, index }))
        .sort((a, b) => {
            const aTime = a.post.publishedAt?.getTime()
            const bTime = b.post.publishedAt?.getTime()
            if (aTime !== undefined && bTime !== undefined && aTime !== bTime)
                return bTime - aTime
            if (aTime === undefined && bTime !== undefined) return 1
            if (aTime !== undefined && bTime === undefined) return -1
            return a.index - b.index
        })
    const kept = new Set(
        ranked.slice(0, Math.max(0, cap)).map(({ index }) => index),
    )
    return posts.filter((_, index) => kept.has(index))
}

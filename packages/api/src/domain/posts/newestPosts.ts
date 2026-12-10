import type { Post } from "./post.js"

type Ranked = Pick<Post, "id" | "publishedAt">

/**
 * The Posts a read of a feed keeps when it lists more than `cap` items: the
 * newest by publication date, then the undated ones in their feed order (a
 * feed with no dates keeps its first items). Dated items published at the
 * same moment keep their feed order, and an item listed twice counts once,
 * as its first copy (the only one returned).
 * The rule is stable, so the same feed always keeps the same Posts and the
 * ones left out are always the oldest. A crawl (`crawlPosts`) and the Older
 * Posts load (`SourceHistory.takePage`) both keep Posts by it. Returns the
 * kept Posts in their feed order, each once.
 */
export function newestPosts<P extends Ranked>(
    listed: readonly P[],
    cap: number,
): P[] {
    const posts = firstCopies(listed)
    if (posts.length <= cap) return posts
    const ranked = posts
        .map((_, index) => index)
        .sort((a, b) => {
            const aTime = posts[a]!.publishedAt?.getTime()
            const bTime = posts[b]!.publishedAt?.getTime()
            if (aTime !== undefined && bTime !== undefined && aTime !== bTime)
                return bTime - aTime
            if (aTime === undefined && bTime !== undefined) return 1
            if (aTime !== undefined && bTime === undefined) return -1
            return a - b
        })
    const kept = new Set(ranked.slice(0, Math.max(0, cap)))
    return posts.filter((_, index) => kept.has(index))
}

/** Each Post once, as its first copy, in feed order. */
export function firstCopies<P extends Pick<Post, "id">>(
    posts: readonly P[],
): P[] {
    const seen = new Set<string>()
    return posts.filter((post) => {
        if (seen.has(post.id)) return false
        seen.add(post.id)
        return true
    })
}

/**
 * The Posts a crawl stores: `newestPosts` of the feed, less any Post the
 * Source has not stored that is dated no later than `floor`, the Source's
 * `cap`-th newest stored Post. Such a Post is not among the Source's newest:
 * an earlier crawl left it out, and the feed has since dropped newer items.
 * Storing it now would make it unread and notify a Post years old. Undated
 * Posts are never held back by the floor.
 */
export function crawlPosts<P extends Ranked>(
    posts: readonly P[],
    cap: number,
    source: { stored: ReadonlySet<string>; floor?: Date },
): P[] {
    const { stored, floor } = source
    return newestPosts(posts, cap).filter(
        (post) =>
            floor === undefined ||
            stored.has(post.id) ||
            post.publishedAt === undefined ||
            post.publishedAt.getTime() > floor.getTime(),
    )
}

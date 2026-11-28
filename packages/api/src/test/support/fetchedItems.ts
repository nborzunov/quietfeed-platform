import type { FetchedFeedItem } from "../../application/feeds/feedFetcher.js"
import type { Post } from "../../domain/posts/post.js"

/** Posts as a feed fetcher returns them: publication times as feed text. */
export function fetchedItems(posts: readonly Post[]): FetchedFeedItem[] {
    return posts.map((post) => ({
        id: post.id,
        title: post.title,
        link: post.link,
        pubDate: post.publishedAt?.toISOString() ?? "",
        content: post.content,
        contentSnippet: post.contentSnippet,
        summary: post.summary,
        ...(post.imageUrl ? { imageUrl: post.imageUrl } : {}),
    }))
}

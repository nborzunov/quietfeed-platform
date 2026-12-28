import { parsePublicationDate, Post } from "../../domain/posts/post.js"
import type { FetchedFeedItem } from "./feedFetcher.js"

/** A fetched feed item as a Post of its Source. */
export function fetchedPost(rssLink: string, item: FetchedFeedItem): Post {
    return new Post({
        id: item.id,
        rssLink,
        title: item.title,
        link: item.link,
        publishedAt: parsePublicationDate(item.pubDate),
        content: item.content,
        contentSnippet: item.contentSnippet,
        summary: item.summary,
        imageUrl: item.imageUrl,
        imageWithheld: item.imageWithheld,
        audioUrl: item.audioUrl,
        lengthSeconds: item.lengthSeconds,
    })
}

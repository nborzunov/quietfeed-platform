import { feedPostId } from "../../domain/posts/feedPostId.js"
import type { FetchedFeedItem } from "./feedFetcher.js"

/** An RSS feed's items with the ids their Posts get, the same in polling and older Posts. */
export function withFeedPostIds(
    items: readonly FetchedFeedItem[],
    rssLink: string,
): FetchedFeedItem[] {
    return items.map((item) => ({ ...item, id: feedPostId(item.id, rssLink) }))
}

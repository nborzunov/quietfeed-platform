import { ownImageUrl } from "../application/images/archivedImages.js"
import type { ImageSize } from "../domain/images/imageAsset.js"
import type { PostListItem } from "../application/posts/postLists.js"
import type { PostSummaryView } from "./contracts/posts.js"

/** A publication time on the wire: ISO text, or "" when the Source gave none. */
export function publicationText(publishedAt: Date | undefined): string {
    return publishedAt?.toISOString() ?? ""
}

/** A Post list row as the API sends it. */
export function postSummaryView(
    item: PostListItem,
    imageSize: ImageSize,
): PostSummaryView {
    const imageUrl = ownImageUrl(item, imageSize)
    return {
        postId: item.postId,
        rssLink: item.rssLink,
        title: item.title,
        link: item.link,
        pubDate: publicationText(item.publishedAt),
        contentSnippet: item.contentSnippet,
        ...(item.lengthSeconds ? { lengthSeconds: item.lengthSeconds } : {}),
        ...(imageUrl ? { imageUrl } : {}),
        read: item.read,
        ...(item.favoriteAt
            ? { favoriteAt: item.favoriteAt.toISOString() }
            : {}),
        ...(item.laterAt ? { laterAt: item.laterAt.toISOString() } : {}),
        ...(item.playback ? { playback: item.playback } : {}),
        ...(item.sourceTitle ? { sourceTitle: item.sourceTitle } : {}),
        ...(item.kind ? { kind: item.kind } : {}),
        ...(item.sourceUnavailable
            ? { sourceUnavailable: item.sourceUnavailable }
            : {}),
        canSubscribe: item.canSubscribe,
        subscribed: item.subscribed,
        ...(item.short ? { short: true } : {}),
        ...(item.muted ? { muted: item.muted } : {}),
    }
}

import { newestFirst } from "../../domain/posts/post.js"
import type { SourceLinkResolver } from "../sources/resolveSourceLink.js"
import { NotSubscribed } from "../../domain/subscriptions/subscription.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { ArchivedImage } from "../../domain/images/imageUrl.js"
import {
    noArchivedImages,
    withArchivedImages,
    type ArchivedImageReader,
} from "../images/archivedImages.js"

export interface GetFeedInput {
    userId: string
    rawRssLink: string
}

export interface FeedItem {
    postId: string
    rssLink: string
    title?: string
    link: string
    pubDate: string
    content: string
    contentSnippet: string
    imageUrl?: string
    /** The archive of `imageUrl`, when ready; `content` already points at archived inline images. */
    archivedImage?: ArchivedImage
    favoriteAt?: Date
    laterAt?: Date
    read: boolean
}

export async function getFeed(
    input: GetFeedInput,
    deps: {
        sourceLinks: SourceLinkResolver
        userPosts: UserPostRepository
        archivedImages?: ArchivedImageReader
    },
): Promise<FeedItem[]> {
    const rssLink = await deps.sourceLinks.resolve(input.rawRssLink)
    const found = await deps.userPosts.listInActiveSubscription(
        input.userId,
        rssLink,
    )
    if (!found.subscribed) throw new NotSubscribed()

    const ordered = newestFirst(
        found.posts.map(({ userPost, post }) => ({
            id: userPost.postId,
            pubDate: post.pubDate,
            rssLink: userPost.rssLink,
            title: post.title,
            link: post.link,
            content: post.content,
            contentSnippet: post.contentSnippet,
            imageUrl: post.imageUrl,
            favoriteAt: userPost.favoriteAt,
            laterAt: userPost.laterAt,
            read: userPost.readState === "read",
        })),
    )

    const archived = await withArchivedImages(
        deps.archivedImages ?? noArchivedImages,
        { posts: ordered },
    )
    return archived.posts.map((item) => ({
        postId: item.id,
        rssLink: item.rssLink,
        title: item.title,
        link: item.link,
        pubDate: item.pubDate,
        content: item.content,
        contentSnippet: item.contentSnippet,
        ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
        ...(item.archivedImage ? { archivedImage: item.archivedImage } : {}),
        read: item.read,
        favoriteAt: item.favoriteAt,
        laterAt: item.laterAt,
    }))
}

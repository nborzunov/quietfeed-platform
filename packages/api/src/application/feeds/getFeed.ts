import { newestFirst } from "../../domain/posts/post.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import type { SourceLinkResolver } from "../sources/resolveSourceLink.js"
import { MissingSource } from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import { NotSubscribed } from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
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
        posts: PostRepository
        subscriptions: SubscriptionRepository
        sources: SourceRepository
        archivedImages?: ArchivedImageReader
    },
): Promise<FeedItem[]> {
    const rssLink = await deps.sourceLinks.resolve(input.rawRssLink)
    const subscription = await deps.subscriptions.find(input.userId, rssLink)
    if (!subscription) throw new NotSubscribed()

    const source = await deps.sources.findByLink(rssLink)
    if (!source) throw new MissingSource(rssLink, input.userId)

    const userPosts = await deps.userPosts.listByUserAndLink(
        input.userId,
        rssLink,
    )
    const posts = await deps.posts.listByIds(
        userPosts.map((userPost) => userPost.postId),
    )
    const postsById = new Map(posts.map((post) => [post.id, post]))
    const ordered = newestFirst(
        userPosts.map((userPost) => {
            const post = postsById.get(userPost.postId)
            return {
                id: userPost.postId,
                pubDate: post?.pubDate ?? "",
                rssLink: userPost.rssLink,
                title: post?.title,
                link: post?.link ?? "",
                content: post?.content ?? "",
                contentSnippet: post?.contentSnippet ?? "",
                imageUrl: post?.imageUrl,
                favoriteAt: userPost.favoriteAt,
                laterAt: userPost.laterAt,
                read: userPost.readState === "read",
            }
        }),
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

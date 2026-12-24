import { newestFirst, type Post } from "../../domain/posts/post.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import type { SourceKind } from "../../domain/sources/source.js"
import type { SourceLinkResolver } from "../sources/resolveSourceLink.js"
import type { SourceHistoryRepository } from "../../domain/sources/sourceHistoryRepository.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import { InvalidSubscription } from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import { refreshSource } from "../sources/refreshSource.js"
import type { Transaction } from "../transaction.js"
import type { FeedFetcher } from "./feedFetcher.js"
import type { ArchivedImage } from "../../domain/images/imageUrl.js"
import {
    noArchivedImages,
    withArchivedImages,
    type ArchivedImageReader,
} from "../images/archivedImages.js"

export interface PreviewFeedInput {
    userId: string
    rawRssLink: string
    now?: Date
}

export interface PreviewPost {
    postId: string
    title: string
    link: string
    publishedAt?: Date
    contentSnippet: string
    imageUrl?: string
    archivedImage?: ArchivedImage
}

export interface PreviewFeedResult {
    rssLink: string
    title?: string
    kind?: SourceKind
    lastFetchAt?: Date
    posts: PreviewPost[]
}

function toPreview(
    rssLink: string,
    title: string | undefined,
    kind: SourceKind | undefined,
    lastFetchAt: Date | undefined,
    posts: (Post & { archivedImage?: ArchivedImage })[],
): PreviewFeedResult {
    return {
        rssLink,
        title,
        kind,
        lastFetchAt,
        posts: newestFirst(posts).map((post) => ({
            postId: post.id,
            title: post.title,
            link: post.link,
            ...(post.publishedAt ? { publishedAt: post.publishedAt } : {}),
            contentSnippet: post.contentSnippet,
            ...(post.imageUrl ? { imageUrl: post.imageUrl } : {}),
            ...(post.archivedImage
                ? { archivedImage: post.archivedImage }
                : {}),
        })),
    }
}

export async function previewFeed(
    input: PreviewFeedInput,
    deps: {
        sources: SourceRepository
        sourceHistories: Pick<SourceHistoryRepository, "find">
        subscriptions: SubscriptionRepository
        posts: PostRepository
        userPosts: UserPostRepository
        feeds: FeedFetcher
        transaction: Transaction
        sourceLinks: SourceLinkResolver
        archivedImages?: ArchivedImageReader
    },
): Promise<PreviewFeedResult> {
    const userId = input.userId.trim()
    if (userId.length === 0)
        throw new InvalidSubscription("User id is required")

    const now = input.now ?? new Date()
    const rssLink = await deps.sourceLinks.resolve(input.rawRssLink)
    const source = await deps.sources.findByLink(rssLink)
    if (!source || source.isStale(now)) {
        const posts = await refreshSource(rssLink, deps)
        const loaded = await deps.sources.findByLink(rssLink)
        if (!loaded)
            throw new Error("Cannot preview a feed that was not stored")
        return toPreview(
            rssLink,
            loaded.title,
            loaded.kind,
            loaded.lastFetchAt,
            posts,
        )
    }

    const { posts } = await withArchivedImages(
        deps.archivedImages ?? noArchivedImages,
        { posts: await deps.posts.listByLink(rssLink) },
    )
    return toPreview(
        rssLink,
        source.title,
        source.kind,
        source.lastFetchAt,
        posts,
    )
}

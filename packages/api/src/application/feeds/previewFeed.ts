import {
    newestFirst,
    type Post,
    PREVIEW_POSTS,
} from "../../domain/posts/post.js"
import type { SourceKind } from "../../domain/sources/source.js"
import type { SourceLinkResolver } from "../sources/resolveSourceLink.js"
import { InvalidSubscription } from "../../domain/subscriptions/subscription.js"
import {
    refreshSource,
    type RefreshSourceDeps,
} from "../sources/refreshSource.js"
import type { ArchivedImage } from "../../domain/images/imageUrl.js"
import {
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
        posts: newestFirst(posts)
            .slice(0, PREVIEW_POSTS)
            .map((post) => ({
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
    deps: RefreshSourceDeps & {
        sourceLinks: SourceLinkResolver
        archivedImages: ArchivedImageReader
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

    const { posts } = await withArchivedImages(deps.archivedImages, {
        posts: await deps.posts.listNewest(rssLink, PREVIEW_POSTS),
    })
    return toPreview(
        rssLink,
        source.title,
        source.kind,
        source.lastFetchAt,
        posts,
    )
}

import type { PostRepository } from "../../domain/posts/postRepository.js"
import { MissingSource, type SourceKind } from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { ArchivedImage } from "../../domain/images/imageUrl.js"
import {
    noArchivedImages,
    withArchivedImages,
    type ArchivedImageReader,
} from "../images/archivedImages.js"

export interface GetTimelineInput {
    userId: string
}

export interface TimelineItem {
    rssLink: string
    title?: string
    kind?: SourceKind
    imageUrl?: string
    /** The archive of the Source image, when ready. */
    archivedImage?: ArchivedImage
    lastFetchAt?: Date
    refresh?: {
        retryAt?: number
        error?: string
        dueAt?: number
        manualAt?: number
    }
    latestPostAt?: string
    subscribedAt?: string
    postCount: number
    unreadCount: number
    notify: boolean
    /** Saved Email choice for Notify, even while the global Email channel masks it. */
    notifyEmail: boolean
}

export async function getTimeline(
    input: GetTimelineInput,
    deps: {
        subscriptions: SubscriptionRepository
        sources: SourceRepository
        posts: PostRepository
        userPosts: UserPostRepository
        archivedImages?: ArchivedImageReader
    },
): Promise<TimelineItem[]> {
    const subscriptions = await deps.subscriptions.listByUser(input.userId)
    const rssLinks = subscriptions.map((subscription) => subscription.rssLink)
    const [stored, postCounts, unreadCounts, latestPublications] =
        await Promise.all([
            deps.sources.listByLinks(rssLinks),
            deps.posts.countByLinks(rssLinks),
            deps.userPosts.countUnreadByLinks(input.userId, rssLinks),
            deps.posts.latestPublicationByLinks(rssLinks),
        ])
    const { sources } = await withArchivedImages(
        deps.archivedImages ?? noArchivedImages,
        { sources: stored },
    )
    const sourcesByLink = new Map(
        sources.map((source) => [source.rssLink, source]),
    )

    return subscriptions.map((subscription) => {
        const source = sourcesByLink.get(subscription.rssLink)
        if (!source) throw new MissingSource(subscription.rssLink, input.userId)

        return {
            refresh: source.refresh.state,
            latestPostAt: latestPublications.get(subscription.rssLink),
            subscribedAt: subscription.subscribedAt.toISOString(),
            rssLink: subscription.rssLink,
            title: source.title,
            kind: source.kind,
            imageUrl: source.imageUrl,
            ...(source.archivedImage
                ? { archivedImage: source.archivedImage }
                : {}),
            lastFetchAt: source.lastFetchAt,
            postCount: postCounts.get(subscription.rssLink) ?? 0,
            unreadCount: unreadCounts.get(subscription.rssLink) ?? 0,
            notify: subscription.notify,
            notifyEmail: subscription.notifyEmail,
        }
    })
}

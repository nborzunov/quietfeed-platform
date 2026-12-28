import type { PostRepository } from "../../domain/posts/postRepository.js"
import { MissingSource, type SourceKind } from "../../domain/sources/source.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { ArchivedImage } from "../../domain/images/imageUrl.js"
import {
    partialHistoryOf,
    type PartialHistory,
} from "../../domain/sources/sourceLink.js"
import { mayHoldShorts } from "../../domain/sources/youtubeVideo.js"
import type { PlatformsOff } from "../../domain/sources/platformsOff.js"
import type { SourceHistoryState } from "../../domain/sources/sourceHistory.js"
import type { SourceHistoryRepository } from "../../domain/sources/sourceHistoryRepository.js"
import {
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
    /** Saved Push choice for Notify, even while the global Push channel masks it. */
    notifyPush: boolean
    /** Where loading the Source's older Posts stands; absent when it never loaded any, or waits for its platform to be switched on. */
    olderPosts?: SourceHistoryState
    /** The platform whose limit ends the Source's history early. */
    partialHistory?: PartialHistory
    /** Hide Shorts; absent for a Source that holds none. */
    hideShorts?: boolean
}

export async function getTimeline(
    input: GetTimelineInput,
    deps: {
        subscriptions: SubscriptionRepository
        posts: PostRepository
        userPosts: UserPostRepository
        archivedImages: ArchivedImageReader
        sourceHistories: Pick<SourceHistoryRepository, "statesByLinks">
        platformsOff: PlatformsOff
    },
): Promise<TimelineItem[]> {
    const entries = await deps.subscriptions.listByUserWithSources(input.userId)
    const rssLinks = entries.map(({ subscription }) => subscription.rssLink)
    const [publications, unreadCounts, { sources }, histories] =
        await Promise.all([
            deps.posts.publicationsByLinks(rssLinks),
            deps.userPosts.countUnreadByLinks(input.userId, rssLinks),
            withArchivedImages(deps.archivedImages, {
                sources: entries.flatMap(({ source }) =>
                    source ? [source] : [],
                ),
            }),
            deps.sourceHistories.statesByLinks(rssLinks),
        ])
    const sourcesByLink = new Map(
        sources.map((source) => [source.rssLink, source]),
    )

    return entries.map(({ subscription }) => {
        const source = sourcesByLink.get(subscription.rssLink)
        if (!source) throw new MissingSource(subscription.rssLink, input.userId)

        const olderPosts = histories.get(subscription.rssLink)
        // "Loading" and "trying again tomorrow" are not so while it is off.
        const waits =
            (olderPosts === "loading" || olderPosts === "failed") &&
            deps.platformsOff.holds(subscription.rssLink)

        return {
            refresh: source.refresh.state,
            latestPostAt: publications
                .get(subscription.rssLink)
                ?.latestAt?.toISOString(),
            subscribedAt: subscription.subscribedAt.toISOString(),
            rssLink: subscription.rssLink,
            title: source.title,
            kind: source.kind,
            imageUrl: source.imageUrl,
            ...(source.archivedImage
                ? { archivedImage: source.archivedImage }
                : {}),
            lastFetchAt: source.lastFetchAt,
            postCount: publications.get(subscription.rssLink)?.count ?? 0,
            unreadCount: unreadCounts.get(subscription.rssLink) ?? 0,
            notify: subscription.notify,
            notifyEmail: subscription.notifyEmail,
            notifyPush: subscription.notifyPush,
            partialHistory: partialHistoryOf(subscription.rssLink),
            ...(mayHoldShorts(subscription.rssLink)
                ? { hideShorts: subscription.hideShorts }
                : {}),
            ...(olderPosts && !waits ? { olderPosts } : {}),
        }
    })
}

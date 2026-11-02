import type { PostRepository } from "../../domain/posts/postRepository.js"
import { MissingSource } from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"


export interface GetTimelineInput {
    userId: string
}

export interface TimelineItem {
    rssLink: string
    title?: string
    lastFetchAt?: Date
    postCount: number
}

export async function getTimeline(
    input: GetTimelineInput,
    deps: {
        subscriptions: SubscriptionRepository
        sources: SourceRepository
        posts: PostRepository
    },
): Promise<TimelineItem[]> {
    const subscriptions = await deps.subscriptions.listByUser(input.userId)

    return Promise.all(subscriptions.map(async (subscription) => {
        const source = await deps.sources.findByLink(subscription.rssLink)
        if (!source) {
            throw new MissingSource(subscription.rssLink, input.userId)
        }
        const postCount = await deps.posts.countByLink(subscription.rssLink)

        return {
            rssLink: subscription.rssLink,
            title: source?.title,
            lastFetchAt: source?.lastFetchAt,
            postCount,
        }
    }))
}
  
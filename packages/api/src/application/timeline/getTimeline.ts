import type { PostRepository } from "../../domain/posts/postRepository.js"
import { MissingSource, type SourceKind } from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"


export interface GetTimelineInput {
    userId: string
}

export interface TimelineItem {
    rssLink: string
    title?: string
    kind?: SourceKind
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
    const rssLinks = subscriptions.map((subscription) => subscription.rssLink)
    const sources = await deps.sources.listByLinks(rssLinks)
    const postCounts = await deps.posts.countByLinks(rssLinks)
    const sourcesByLink = new Map(sources.map((source) => [source.rssLink, source]))

    return subscriptions.map((subscription) => {
        const source = sourcesByLink.get(subscription.rssLink)
        if (!source) throw new MissingSource(subscription.rssLink, input.userId)

        return {
            rssLink: subscription.rssLink,
            title: source.title,
            kind: source.kind,
            lastFetchAt: source.lastFetchAt,
            postCount: postCounts.get(subscription.rssLink) ?? 0,
        }
    })
}
  
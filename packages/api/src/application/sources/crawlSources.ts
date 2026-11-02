import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import { addPostsForSubscribers } from "../userPosts/addPostsForSubscribers.js"
import type { RefreshSourceDeps } from "./refreshSource.js"
import { InvalidRssLink, refreshSource } from "./refreshSource.js"

export interface CrawlSourcesDeps extends RefreshSourceDeps {
    subscriptions: SubscriptionRepository
    userPosts: UserPostRepository
}

function yieldEventLoop(): Promise<void> {
    return new Promise((resolve) => {
        setImmediate(resolve)
    })
}

export async function crawlSources(
    deps: CrawlSourcesDeps,
    options: {
        now?: Date
        onFeedError: (rssLink: string, error: unknown) => void
    },
): Promise<void> {
    const now = options.now ?? new Date()
    const sources = await deps.sources.list()

    for (const source of sources) {
        await yieldEventLoop()

        const subscribers = await deps.subscriptions.listByLink(source.rssLink)
        if (subscribers.length === 0) continue
        if (!source.isStale(now)) continue

        try {
            const posts = await refreshSource(source.rssLink, deps)
            await addPostsForSubscribers(source.rssLink, posts, deps)
        } catch (error) {
            if (!(error instanceof InvalidRssLink)) throw error
            options.onFeedError(source.rssLink, error)
        }
    }
}

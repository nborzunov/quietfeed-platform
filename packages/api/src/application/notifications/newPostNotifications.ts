import {
    discoveredPosts,
    newPostTargets,
    type DiscoveredPosts,
} from "../../domain/notifications/newPosts.js"
import type { Subscription } from "../../domain/subscriptions/subscription.js"
import type { UserPost } from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import {
    bestEffort,
    publishPostUnreadCounts,
    type LiveEventLog,
    type LiveEvents,
} from "../events/liveEvents.js"
import type {
    SourceNotificationInput,
    NotificationRecord,
} from "./createNotification.js"

/** `app.notify` as far as new Posts are concerned. */
export interface NewPostNotifier {
    recordSourceNotifications(
        input: readonly SourceNotificationInput[],
    ): Promise<NotificationRecord[]>
    announceNotifications(records: readonly NotificationRecord[]): Promise<void>
}

export interface NewPostNotificationDeps {
    notify: NewPostNotifier
    userPosts: Pick<UserPostRepository, "unreadByUsersForSource">
    events: LiveEvents
    log: LiveEventLog
}

/** What one crawl of one Source discovered, to announce after it commits. */
export interface NewPostsDiscovery {
    discovered: DiscoveredPosts[]
    records: NotificationRecord[]
}

/** The refresh seam: `record` runs inside the crawl transaction, `announce` after commit. */
export interface NewPostsHook {
    record(
        created: readonly UserPost[],
        subscribers: readonly Subscription[],
    ): Promise<NewPostsDiscovery>
    announce(discovery: NewPostsDiscovery): Promise<void>
}

/**
 * Stores the notifications for Posts a crawl made unread, together with the Posts
 * themselves (call it inside the crawl transaction). `created` is exactly the
 * UserPosts this crawl inserted, so a second instance crawling the same Posts
 * creates none, and the notifications' dedupe keys back that up.
 */
export async function recordNewPostNotifications(
    deps: Pick<NewPostNotificationDeps, "notify">,
    created: readonly UserPost[],
    subscribers: readonly Subscription[],
): Promise<NewPostsDiscovery> {
    const discovered = discoveredPosts(created)
    const subscriptionKey = (userId: string, rssLink: string) =>
        JSON.stringify([userId, rssLink])
    const byReader = new Map(
        subscribers.map((subscription) => [
            subscriptionKey(subscription.userId, subscription.rssLink),
            subscription,
        ]),
    )
    const input: SourceNotificationInput[] = []
    for (const group of discovered) {
        const subscription = byReader.get(
            subscriptionKey(group.userId, group.rssLink),
        )
        if (!subscription) continue
        for (const target of newPostTargets(group, subscription))
            input.push({ subscription, target })
    }
    const records = await deps.notify.recordSourceNotifications(input)
    return { discovered, records }
}

/**
 * After-commit effects: `posts.discovered` and the new Post unread counts for every
 * reader who got new Posts, then each notification's events and email job.
 * Never throws; live events are best effort and clients also poll.
 */
export async function announceNewPostNotifications(
    deps: NewPostNotificationDeps,
    discovery: NewPostsDiscovery,
): Promise<void> {
    const usersBySource = new Map<string, string[]>()
    for (const { userId, rssLink, postIds } of discovery.discovered) {
        await bestEffort(
            deps.log,
            "new Post event failed",
            () =>
                deps.events.publish("posts.discovered", {
                    userId,
                    rssLink,
                    postIds,
                }),
            { userId, rssLink },
        )
        const users = usersBySource.get(rssLink)
        if (users) users.push(userId)
        else usersBySource.set(rssLink, [userId])
    }
    for (const [rssLink, userIds] of usersBySource)
        await publishPostUnreadCounts(deps, userIds, rssLink)
    await deps.notify.announceNotifications(discovery.records)
}

export function newPostsHook(deps: NewPostNotificationDeps): NewPostsHook {
    return {
        record: (created, subscribers) =>
            recordNewPostNotifications(deps, created, subscribers),
        announce: (discovery) => announceNewPostNotifications(deps, discovery),
    }
}

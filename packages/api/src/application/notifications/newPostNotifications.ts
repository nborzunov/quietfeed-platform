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
    CreateNotificationInput,
    NotificationRecord,
} from "./createNotification.js"

/** `app.notify` as far as new Posts are concerned. */
export interface NewPostNotifier {
    record(input: CreateNotificationInput): Promise<NotificationRecord>
    announce(record: NotificationRecord): Promise<void>
}

export interface NewPostNotificationDeps {
    notify: NewPostNotifier
    userPosts: Pick<
        UserPostRepository,
        "countUnreadTotal" | "countUnreadByLinks"
    >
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
    const records: NotificationRecord[] = []
    for (const group of discovered) {
        const subscription =
            subscribers.find(
                (candidate) =>
                    candidate.userId === group.userId &&
                    candidate.rssLink === group.rssLink,
            ) ?? null
        for (const target of newPostTargets(group, subscription)) {
            records.push(
                await deps.notify.record({ userId: group.userId, target }),
            )
        }
    }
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
    for (const group of discovery.discovered) {
        await bestEffort(
            deps.log,
            "new post events failed",
            async () => {
                await deps.events.publish("posts.discovered", {
                    userId: group.userId,
                    rssLink: group.rssLink,
                    postIds: group.postIds,
                })
                await publishPostUnreadCounts(deps, group.userId, group.rssLink)
            },
            { userId: group.userId, rssLink: group.rssLink },
        )
    }
    for (const record of discovery.records) await deps.notify.announce(record)
}

export function newPostsHook(deps: NewPostNotificationDeps): NewPostsHook {
    return {
        record: (created, subscribers) =>
            recordNewPostNotifications(deps, created, subscribers),
        announce: (discovery) => announceNewPostNotifications(deps, discovery),
    }
}

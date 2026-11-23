import type { EventBus } from "../../domain/events/eventBus.js"
import type { EventPayloads } from "../../domain/events/payloads.js"
import {
    discoveredPosts,
    newPostTargets,
    type DiscoveredPosts,
} from "../../domain/notifications/newPosts.js"
import type { Subscription } from "../../domain/subscriptions/subscription.js"
import type { UserPost } from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { DeliveryLog } from "../delivery/deliveryDeps.js"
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
    events: Pick<EventBus<EventPayloads>, "publish">
    log: Pick<DeliveryLog, "warn">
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
        try {
            await deps.events.publish("posts.discovered", {
                userId: group.userId,
                rssLink: group.rssLink,
                postIds: group.postIds,
            })
            const [unreadTotal, bySource] = await Promise.all([
                deps.userPosts.countUnreadTotal(group.userId),
                deps.userPosts.countUnreadByLinks(group.userId, [
                    group.rssLink,
                ]),
            ])
            await deps.events.publish("unread.changed", {
                userId: group.userId,
                kind: "posts",
                unreadTotal,
                sources: [
                    {
                        rssLink: group.rssLink,
                        unreadCount: bySource.get(group.rssLink) ?? 0,
                    },
                ],
            })
        } catch (error) {
            deps.log.warn(
                { err: error, userId: group.userId, rssLink: group.rssLink },
                "new post events failed",
            )
        }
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

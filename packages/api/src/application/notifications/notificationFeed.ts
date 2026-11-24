import type { Digest } from "../../domain/digests/digest.js"
import type { DigestRepository } from "../../domain/digests/digestRepository.js"
import type { EventBus } from "../../domain/events/eventBus.js"
import type { EventPayloads } from "../../domain/events/payloads.js"
import {
    MissingNotification,
    type Notification,
} from "../../domain/notifications/notification.js"
import type { NotificationRepository } from "../../domain/notifications/notificationRepository.js"
import type { Page, PageRequest } from "../../domain/pagination.js"
import type { Post } from "../../domain/posts/post.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import type { Source } from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { ArchivedImage } from "../../domain/images/imageUrl.js"
import {
    noArchivedImages,
    withArchivedImages,
    type ArchivedImageReader,
} from "../images/archivedImages.js"

/** Unread-count events for the notification feed; best effort. */
export interface NotificationReadDeps {
    notifications: NotificationRepository
    events: Pick<EventBus<EventPayloads>, "publish">
    now: () => Date
}

export interface NotificationFeedDeps extends NotificationReadDeps {
    digests: DigestRepository
    posts: PostRepository
    sources: SourceRepository
    /** Ready archives for images; absent means provider URLs. */
    archivedImages?: ArchivedImageReader
}

/** A notification with what its feed item shows, loaded in batches. */
export type NotificationFeedEntry =
    | {
          notification: Notification
          type: "new_post"
          post: Post & { archivedImage?: ArchivedImage }
          source: FeedSource
      }
    | {
          notification: Notification
          type: "new_posts_burst"
          source: FeedSource
          postCount: number
      }
    | { notification: Notification; type: "digest"; digest: Digest }

/** The Source as a feed item shows it; the Source row may be gone after erasure. */
export type FeedSource = {
    rssLink: string
    title?: string
    kind?: Source["kind"]
    imageUrl?: string
    archivedImage?: ArchivedImage
}

/** Newest first. Items whose Post or Digest no longer exists are left out of the page. */
export async function listNotificationFeed(
    deps: NotificationFeedDeps,
    userId: string,
    page: PageRequest,
): Promise<Page<NotificationFeedEntry>> {
    const { items, nextCursor } = await deps.notifications.listByUser(
        userId,
        page,
    )
    const postIds: string[] = []
    const rssLinks = new Set<string>()
    const digestIds: string[] = []
    for (const { target } of items) {
        if (target.type === "new_post") postIds.push(target.postId)
        if (target.type !== "digest") rssLinks.add(target.rssLink)
        if (target.type === "digest") digestIds.push(target.digestId)
    }
    const [posts, sources, digests] = await Promise.all([
        postIds.length > 0 ? deps.posts.listByIds(postIds) : [],
        rssLinks.size > 0 ? deps.sources.listByLinks([...rssLinks]) : [],
        Promise.all(
            digestIds.map((digestId) =>
                deps.digests.findById(userId, digestId),
            ),
        ),
    ])
    const archived = await withArchivedImages(
        deps.archivedImages ?? noArchivedImages,
        { posts, sources },
    )
    const postById = new Map(archived.posts.map((post) => [post.id, post]))
    const sourceByLink = new Map(
        archived.sources.map((source) => [source.rssLink, source]),
    )
    const digestById = new Map(
        digests.flatMap((digest) => (digest ? [[digest.id, digest]] : [])),
    )
    const feedSource = (rssLink: string): FeedSource => {
        const source = sourceByLink.get(rssLink)
        return {
            rssLink,
            title: source?.title,
            kind: source?.kind,
            imageUrl: source?.imageUrl,
            archivedImage: source?.archivedImage,
        }
    }

    const entries: NotificationFeedEntry[] = []
    for (const notification of items) {
        const target = notification.target
        if (target.type === "new_post") {
            const post = postById.get(target.postId)
            if (!post) continue
            entries.push({
                notification,
                type: "new_post",
                post,
                source: feedSource(target.rssLink),
            })
            continue
        }
        if (target.type === "new_posts_burst") {
            entries.push({
                notification,
                type: "new_posts_burst",
                source: feedSource(target.rssLink),
                postCount: target.postIds.length,
            })
            continue
        }
        const digest = digestById.get(target.digestId)
        if (!digest) continue
        entries.push({ notification, type: "digest", digest })
    }
    return { items: entries, nextCursor }
}

export function unreadNotificationCount(
    deps: Pick<NotificationReadDeps, "notifications">,
    userId: string,
): Promise<number> {
    return deps.notifications.countUnread(userId)
}

/** Clicking a notification reads it (bursts are read only this way). Idempotent. */
export async function markNotificationRead(
    deps: NotificationReadDeps,
    userId: string,
    notificationId: string,
): Promise<{ notification: Notification; unreadCount: number }> {
    const current = await deps.notifications.findById(userId, notificationId)
    if (!current) throw new MissingNotification(userId, notificationId)
    if (current.read)
        return {
            notification: current,
            unreadCount: await deps.notifications.countUnread(userId),
        }
    const notification = await deps.notifications.markRead(
        userId,
        notificationId,
        deps.now(),
    )
    if (!notification) throw new MissingNotification(userId, notificationId)
    const unreadCount = await deps.notifications.countUnread(userId)
    await publishUnread(deps, userId, unreadCount)
    return { notification, unreadCount }
}

/** "Mark all read"; returns how many were unread. */
export async function markAllNotificationsRead(
    deps: NotificationReadDeps,
    userId: string,
): Promise<number> {
    const marked = await deps.notifications.markAllRead(userId, deps.now())
    if (marked > 0) await publishUnread(deps, userId, 0)
    return marked
}

/**
 * The reader opened a Post: the notifications the domain says that reads
 * (`isReadByOpeningPost`: its `new_post`, never a burst) are marked read.
 * Returns how many changed.
 */
export async function markPostNotificationRead(
    deps: NotificationReadDeps,
    userId: string,
    postId: string,
): Promise<number> {
    const candidates = await deps.notifications.listUnreadByPost(userId, postId)
    const opened = candidates.filter((notification) =>
        notification.isReadByOpeningPost(postId),
    )
    for (const notification of opened)
        await deps.notifications.markRead(userId, notification.id, deps.now())
    if (opened.length > 0)
        await publishUnread(
            deps,
            userId,
            await deps.notifications.countUnread(userId),
        )
    return opened.length
}

async function publishUnread(
    deps: Pick<NotificationReadDeps, "events">,
    userId: string,
    unreadCount: number,
): Promise<void> {
    try {
        await deps.events.publish("unread.changed", {
            userId,
            kind: "notifications",
            unreadCount,
        })
    } catch {
        // Live events are best effort; clients refetch on reconnect and poll.
    }
}

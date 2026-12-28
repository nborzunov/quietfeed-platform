import type { DigestPreview } from "../../domain/digests/digest.js"
import type { DigestRepository } from "../../domain/digests/digestRepository.js"
import {
    MissingNotification,
    type Notification,
} from "../../domain/notifications/notification.js"
import type { NotificationRepository } from "../../domain/notifications/notificationRepository.js"
import type { UnreadNotificationCount } from "../../domain/notifications/unreadCount.js"
import type { Page, PageRequest } from "../../domain/pagination.js"
import type { Post } from "../../domain/posts/post.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import type { Source } from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { ArchivedImage } from "../../domain/images/imageUrl.js"
import {
    bestEffort,
    publishNotificationUnreadCount,
    type LiveEventLog,
    type LiveEvents,
} from "../events/liveEvents.js"
import {
    withArchivedImages,
    type ArchivedImageReader,
} from "../images/archivedImages.js"

/** Unread-count events for the notification feed; best effort. */
export interface NotificationReadDeps {
    notifications: NotificationRepository
    events: LiveEvents
    now: () => Date
    /** Warnings for best-effort work: unread-count events and the count after Mark all read. */
    log: LiveEventLog
}

export interface NotificationFeedDeps extends NotificationReadDeps {
    digests: Pick<DigestRepository, "listPreviews">
    posts: PostRepository
    sources: SourceRepository
    /** Ready archives for images; `noArchivedImages` when the archive is off. */
    archivedImages: ArchivedImageReader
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
    | {
          notification: Notification
          type: "digest"
          digest: DigestPreview
          /** The snapshot the notification was created with. */
          postCount: number
          titles: string[]
      }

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
        switch (target.type) {
            case "new_post":
                postIds.push(target.postId)
                rssLinks.add(target.rssLink)
                break
            case "new_posts_burst":
                rssLinks.add(target.rssLink)
                break
            case "digest":
                digestIds.push(target.digestId)
                break
        }
    }
    const [posts, sources, digests] = await Promise.all([
        postIds.length > 0 ? deps.posts.listByIds(postIds) : [],
        rssLinks.size > 0 ? deps.sources.listByLinks([...rssLinks]) : [],
        digestIds.length > 0
            ? deps.digests.listPreviews(userId, digestIds)
            : [],
    ])
    const archived = await withArchivedImages(deps.archivedImages, {
        posts,
        sources,
    })
    const postById = new Map(archived.posts.map((post) => [post.id, post]))
    const sourceByLink = new Map(
        archived.sources.map((source) => [source.rssLink, source]),
    )
    const digestById = new Map(digests.map((digest) => [digest.id, digest]))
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
        switch (target.type) {
            case "new_post": {
                const post = postById.get(target.postId)
                if (post)
                    entries.push({
                        notification,
                        type: "new_post",
                        post,
                        source: feedSource(target.rssLink),
                    })
                break
            }
            case "new_posts_burst":
                entries.push({
                    notification,
                    type: "new_posts_burst",
                    source: feedSource(target.rssLink),
                    postCount: target.postIds.length,
                })
                break
            case "digest": {
                const digest = digestById.get(target.digestId)
                if (digest)
                    entries.push({
                        notification,
                        type: "digest",
                        digest,
                        postCount: target.postCount,
                        titles: target.titles,
                    })
                break
            }
        }
    }
    return { items: entries, nextCursor }
}

export function unreadNotificationCount(
    deps: Pick<NotificationReadDeps, "notifications">,
    userId: string,
): Promise<UnreadNotificationCount> {
    return deps.notifications.countUnread(userId)
}

/** Clicking a notification reads it (bursts are read only this way). Idempotent. */
export async function markNotificationRead(
    deps: NotificationReadDeps,
    userId: string,
    notificationId: string,
): Promise<{ notification: Notification } & UnreadNotificationCount> {
    const result = await deps.notifications.markRead(
        userId,
        notificationId,
        deps.now(),
    )
    if (!result) throw new MissingNotification(userId, notificationId)
    const count = await deps.notifications.countUnread(userId)
    if (result.changed) await publishUnread(deps, userId, count)
    return { notification: result.notification, ...count }
}

/**
 * "Mark all read"; returns how many were unread and the unread count after it.
 * The count is read after marking, not assumed 0: a Notification created right
 * after the marking committed is still unread. The marking is already saved, so
 * a failed count leaves the count out (clients reload it) instead of failing.
 */
export async function markAllNotificationsRead(
    deps: NotificationReadDeps,
    userId: string,
): Promise<{ marked: number } & Partial<UnreadNotificationCount>> {
    const marked = await deps.notifications.markAllRead(userId, deps.now())
    let count: UnreadNotificationCount
    try {
        count = await deps.notifications.countUnread(userId)
    } catch (error) {
        deps.log.warn(
            { err: error, userId },
            "Counting unread Notifications after Mark all read failed",
        )
        // Other tabs still learn of the marking; the event counts again itself.
        // Not awaited: it may wait for a connection as long as this count did.
        if (marked > 0) void publishUnread(deps, userId)
        return { marked }
    }
    if (marked > 0) await publishUnread(deps, userId, count)
    return { marked, ...count }
}

/** Opening a Post reads its single-Post Notification and publishes any change. */
export async function readNotificationForOpenedPost(
    deps: NotificationReadDeps,
    userId: string,
    postId: string,
): Promise<{ marked: number } & Partial<UnreadNotificationCount>> {
    const marked = await deps.notifications.markPostRead(
        userId,
        postId,
        deps.now(),
    )
    if (marked === 0) return { marked }
    const count = await deps.notifications.countUnread(userId)
    await publishUnread(deps, userId, count)
    return { marked, ...count }
}

/** The explicit HTTP action also returns the badge count if nothing changed. */
export async function markPostNotificationRead(
    deps: NotificationReadDeps,
    userId: string,
    postId: string,
): Promise<{ marked: number } & UnreadNotificationCount> {
    const { marked, unreadCount, unreadSequence } =
        await readNotificationForOpenedPost(deps, userId, postId)
    if (unreadCount === undefined || unreadSequence === undefined)
        return { marked, ...(await deps.notifications.countUnread(userId)) }
    return { marked, unreadCount, unreadSequence }
}

function publishUnread(
    deps: Pick<NotificationReadDeps, "events" | "notifications" | "log">,
    userId: string,
    count?: UnreadNotificationCount,
): Promise<void> {
    return bestEffort(
        deps.log,
        "notification unread event failed",
        () => publishNotificationUnreadCount(deps, userId, count),
        { userId },
    )
}

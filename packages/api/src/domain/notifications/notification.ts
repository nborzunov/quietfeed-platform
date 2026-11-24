export type NotificationType = "digest" | "new_post" | "new_posts_burst"

export const NOTIFICATION_TYPES: readonly NotificationType[] = [
    "digest",
    "new_post",
    "new_posts_burst",
]

/** More than this many new Posts for one Source in one crawl become one burst notification. */
export const BURST_THRESHOLD = 3

/** Number of Post titles a Digest notification shows before "+N more". */
export const DIGEST_PREVIEW_TITLES = 3

/**
 * The notification types opening a Post reads: its own `new_post`. A burst is
 * read only by clicking it, even when the opened Post was part of it.
 */
export const READ_BY_OPENING_POST: readonly NotificationType[] = ["new_post"]

export function isBurst(newPostCount: number): boolean {
    return newPostCount > BURST_THRESHOLD
}

export class InvalidNotification extends Error {
    constructor(message: string) {
        super(message)
    }
}

export class MissingNotification extends Error {
    readonly userId: string
    readonly notificationId: string

    constructor(userId: string, notificationId: string) {
        super("This notification does not exist")
        this.userId = userId
        this.notificationId = notificationId
    }
}

/** What a notification points at, with the snapshot its feed item needs. */
export type NotificationTarget =
    | { type: "new_post"; postId: string; rssLink: string }
    | {
          type: "new_posts_burst"
          rssLink: string
          /** The new Posts of that crawl; the burst opens the Source filtered to unread. */
          postIds: string[]
      }
    | {
          type: "digest"
          digestId: string
          postCount: number
          /** First Post titles, at most DIGEST_PREVIEW_TITLES. */
          titles: string[]
      }

/**
 * An in-app feed item. One per (user, dedupe key): one per Post for `new_post`,
 * one per Digest, and one per crawl burst (keyed by its smallest Post id, because a
 * Post is new for a user in exactly one crawl).
 */
export class Notification {
    readonly id: string
    readonly userId: string
    readonly target: NotificationTarget
    readonly readAt?: Date
    readonly createdAt: Date

    constructor(input: {
        id: string
        userId: string
        target: NotificationTarget
        readAt?: Date
        createdAt: Date
    }) {
        const id = input.id.trim()
        const userId = input.userId.trim()
        if (id.length === 0)
            throw new InvalidNotification("Notification id is required")
        if (userId.length === 0)
            throw new InvalidNotification("User id is required")
        const target = input.target
        if (
            target.type === "new_posts_burst" &&
            !isBurst(target.postIds.length)
        )
            throw new InvalidNotification(
                `A burst has more than ${BURST_THRESHOLD} Posts`,
            )
        if (target.type === "digest" && target.postCount < 1)
            throw new InvalidNotification("A Digest has at least one Post")
        if (
            target.type === "digest" &&
            target.titles.length > DIGEST_PREVIEW_TITLES
        )
            throw new InvalidNotification("Too many Digest preview titles")

        this.id = id
        this.userId = userId
        this.target = target
        this.readAt = input.readAt
        this.createdAt = input.createdAt
    }

    get type(): NotificationType {
        return this.target.type
    }

    get dedupeKey(): string {
        return notificationDedupeKey(this.target)
    }

    get read(): boolean {
        return this.readAt !== undefined
    }

    /** Marking read is idempotent: the first read time is kept. */
    markRead(at: Date): Notification {
        if (this.readAt) return this
        return new Notification({ ...this, readAt: at })
    }

    /** Opening a Post reads its `new_post` notification; bursts are read only by clicking them. */
    isReadByOpeningPost(postId: string): boolean {
        return (
            READ_BY_OPENING_POST.includes(this.type) &&
            this.target.type === "new_post" &&
            this.target.postId === postId
        )
    }
}

export function notificationDedupeKey(target: NotificationTarget): string {
    switch (target.type) {
        case "new_post":
            return `new_post:${target.postId}`
        case "digest":
            return `digest:${target.digestId}`
        case "new_posts_burst":
            return `new_posts_burst:${[...target.postIds].sort()[0]}`
    }
}

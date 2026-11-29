import type { SourceKind } from "../sources/source.js"
import { finishesPlayback, keepsPlayback, type Playback } from "./playback.js"

export class InvalidUserPost extends Error {
    constructor(message: string) {
        super(message)
    }
}

export class MissingUserPost extends Error {
    readonly userId: string
    readonly postId: string

    constructor(userId: string, postId: string) {
        super("This post is not in your feed")
        this.userId = userId
        this.postId = postId
    }
}

/** The saved playback position of a video or podcast, and when it was saved. */
export type SavedPlayback = Playback & { updatedAt: Date }

export class UserPost {
    readonly userId: string
    readonly postId: string
    readonly rssLink: string
    readonly favoriteAt?: Date
    readonly laterAt?: Date
    readonly readState: "read" | "unread"
    readonly playback?: SavedPlayback

    constructor(input: {
        userId: string
        postId: string
        rssLink: string
        readState: "read" | "unread"
        favoriteAt?: Date
        laterAt?: Date
        playback?: SavedPlayback
    }) {
        const userId = input.userId.trim()
        const postId = input.postId.trim()
        const rssLink = input.rssLink.trim()
        if (userId.length === 0)
            throw new InvalidUserPost("User id is required")
        if (postId.length === 0)
            throw new InvalidUserPost("Post id is required")
        if (rssLink.length === 0)
            throw new InvalidUserPost("Rss link is required")

        this.favoriteAt = input.favoriteAt
        this.laterAt = input.laterAt
        this.userId = userId
        this.postId = postId
        this.rssLink = rssLink
        this.readState = input.readState
        if (input.playback) {
            assertPlayback(input.playback)
            this.playback = input.playback
        }
    }

    toggleCollection(
        collection: "favorite" | "later",
        now = new Date(),
    ): UserPost {
        const key = collection === "favorite" ? "favoriteAt" : "laterAt"
        return new UserPost({ ...this, [key]: this[key] ? undefined : now })
    }

    /**
     * Saves where the reader stopped a video or podcast (`kind`, its
     * Source's). Playback that reaches about 90% reads the Post; an
     * unfinished one keeps its read state.
     */
    recordPlayback(
        playback: Playback,
        now: Date,
        kind: SourceKind | undefined,
    ): UserPost {
        if (!keepsPlayback(kind))
            throw new InvalidUserPost(
                "Only videos and podcasts keep a playback position",
            )
        assertPlayback(playback)
        const finished = finishesPlayback(this.playback, playback)
        return new UserPost({
            ...this,
            readState: finished ? "read" : this.readState,
            playback: {
                position: playback.position,
                duration: playback.duration,
                updatedAt: now,
            },
        })
    }

    /** Changes the read state whatever the progress, and keeps the position. */
    toggleRead(): UserPost {
        const readState = this.readState === "read" ? "unread" : "read"
        return new UserPost({
            ...this,
            userId: this.userId,
            postId: this.postId,
            rssLink: this.rssLink,
            readState,
        })
    }
}

function assertPlayback(playback: Playback) {
    const { position, duration } = playback
    if (!Number.isInteger(position) || !Number.isInteger(duration))
        throw new InvalidUserPost("A playback position is in whole seconds")
    if (duration <= 0 || position < 0 || position > duration)
        throw new InvalidUserPost(
            "A playback position is within the Post's duration",
        )
}

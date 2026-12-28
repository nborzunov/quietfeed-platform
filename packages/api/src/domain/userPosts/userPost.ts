import type { SourceKind } from "../sources/source.js"
import type { MuteReason } from "../muting/muteRule.js"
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

/** Why and since when the reader's Post is muted. */
export type Mute = MuteReason & { at: Date }

/**
 * A reader's state for one Post. The default is read, in no collection, not
 * muted and with no playback: a Post the reader never changed has exactly this state, so
 * only a state that differs from it is stored.
 */
export class UserPost {
    readonly userId: string
    readonly postId: string
    readonly rssLink: string
    readonly favoriteAt?: Date
    readonly laterAt?: Date
    readonly readState: "read" | "unread"
    readonly playback?: SavedPlayback
    /** Muted implies read. */
    readonly mute?: Mute

    constructor(input: {
        userId: string
        postId: string
        rssLink: string
        readState: "read" | "unread"
        favoriteAt?: Date
        laterAt?: Date
        playback?: SavedPlayback
        mute?: Mute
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
        if (input.mute) {
            if (input.readState !== "read")
                throw new InvalidUserPost("A muted Post is read")
            this.mute = input.mute
        }
        if (input.playback) {
            assertPlayback(input.playback)
            this.playback = input.playback
        }
    }

    /** The state of a Post the reader never changed. */
    static byDefault(input: {
        userId: string
        postId: string
        rssLink: string
    }): UserPost {
        return new UserPost({ ...input, readState: "read" })
    }

    /** Equal to the default state, so nothing needs to be stored for it. */
    get isDefault(): boolean {
        return (
            this.readState === "read" &&
            this.favoriteAt === undefined &&
            this.laterAt === undefined &&
            this.playback === undefined &&
            this.mute === undefined
        )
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

    /** Muted now: read, and out of the lists that hide muted Posts. */
    muted(reason: MuteReason, at: Date): UserPost {
        return new UserPost({
            ...this,
            readState: "read",
            mute: { ...reason, at },
        })
    }

    /** Not muted any more: a normal read Post. */
    unmuted(): UserPost {
        return new UserPost({ ...this, mute: undefined })
    }

    /**
     * Changes the read state whatever the progress, and keeps the position.
     * Marking a muted Post as unread brings it back, so it is not muted.
     */
    toggleRead(): UserPost {
        const readState = this.readState === "read" ? "unread" : "read"
        return new UserPost({
            ...this,
            userId: this.userId,
            postId: this.postId,
            rssLink: this.rssLink,
            readState,
            mute: readState === "unread" ? undefined : this.mute,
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

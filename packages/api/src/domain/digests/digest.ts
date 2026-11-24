export type DigestFrequency = "daily" | "weekly"

export const DIGEST_FREQUENCIES: readonly DigestFrequency[] = [
    "daily",
    "weekly",
]

export class InvalidDigest extends Error {
    constructor(message: string) {
        super(message)
    }
}

export class MissingDigest extends Error {
    readonly userId: string
    readonly digestId: string

    constructor(userId: string, digestId: string) {
        super("This digest does not exist")
        this.userId = userId
        this.digestId = digestId
    }
}

/** A reference to one Post in a Digest; `position` orders the Digest from 0. */
export type DigestPostRef = {
    postId: string
    rssLink: string
    position: number
}

/**
 * A fixed list of Posts covering one daily or weekly period for a user.
 * Empty periods produce no Digest, so a Digest always has at least one Post.
 * Read, Favorite and Later are not stored here; readers show their current state.
 */
export class Digest {
    readonly id: string
    readonly userId: string
    readonly frequency: DigestFrequency
    /** Inclusive start of the covered period. Unique per user. */
    readonly periodStart: Date
    /** Exclusive end of the covered period; the next Digest starts here. */
    readonly periodEnd: Date
    readonly createdAt: Date
    readonly posts: readonly DigestPostRef[]

    constructor(input: {
        id: string
        userId: string
        frequency: DigestFrequency
        periodStart: Date
        periodEnd: Date
        createdAt: Date
        posts: readonly { postId: string; rssLink: string }[]
    }) {
        const id = input.id.trim()
        const userId = input.userId.trim()
        if (id.length === 0) throw new InvalidDigest("Digest id is required")
        if (userId.length === 0) throw new InvalidDigest("User id is required")
        if (!DIGEST_FREQUENCIES.includes(input.frequency))
            throw new InvalidDigest("Frequency is invalid")
        if (
            Number.isNaN(input.periodStart.getTime()) ||
            Number.isNaN(input.periodEnd.getTime())
        )
            throw new InvalidDigest("Period is required")
        if (input.periodEnd.getTime() <= input.periodStart.getTime())
            throw new InvalidDigest("Period must end after it starts")
        if (input.posts.length === 0)
            throw new InvalidDigest("A Digest needs at least one Post")
        const postIds = new Set(input.posts.map((post) => post.postId))
        if (postIds.size !== input.posts.length)
            throw new InvalidDigest("A Post appears in a Digest once")

        this.id = id
        this.userId = userId
        this.frequency = input.frequency
        this.periodStart = input.periodStart
        this.periodEnd = input.periodEnd
        this.createdAt = input.createdAt
        this.posts = input.posts.map((post, position) => ({
            postId: post.postId,
            rssLink: post.rssLink,
            position,
        }))
    }

    get postCount(): number {
        return this.posts.length
    }
}

/** Metadata used by a Notification preview. Its snapshot supplies the Post count and titles. */
export type DigestPreview = Pick<
    Digest,
    "id" | "frequency" | "periodStart" | "periodEnd"
>

/** A Digest without its Post list, for history pages. */
export type DigestSummary = {
    id: string
    userId: string
    frequency: DigestFrequency
    periodStart: Date
    periodEnd: Date
    createdAt: Date
    postCount: number
}

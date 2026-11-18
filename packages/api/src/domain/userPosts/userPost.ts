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

export class UserPost {
    readonly userId: string
    readonly postId: string
    readonly rssLink: string
    readonly favoriteAt?: Date
    readonly laterAt?: Date
    readonly readState: "read" | "unread"

    constructor(input: {
        userId: string
        postId: string
        rssLink: string
        readState: "read" | "unread"
        favoriteAt?: Date
        laterAt?: Date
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
    }

    toggleCollection(
        collection: "favorite" | "later",
        now = new Date(),
    ): UserPost {
        const key = collection === "favorite" ? "favoriteAt" : "laterAt"
        return new UserPost({ ...this, [key]: this[key] ? undefined : now })
    }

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

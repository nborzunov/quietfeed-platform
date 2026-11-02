export class InvalidUserPost extends Error {
    constructor(message: string) {
        super(message)
    }
}

export class UserPost {
    readonly userId: string
    readonly postId: string
    readonly rssLink: string
    readonly readState: "read" | "unread"

    constructor(input: { userId: string; postId: string; rssLink: string; readState: "read" | "unread" }) {
        const userId = input.userId.trim()
        const postId = input.postId.trim()
        const rssLink = input.rssLink.trim()
        if (userId.length === 0) throw new InvalidUserPost("User id is required")
        if (postId.length === 0) throw new InvalidUserPost("Post id is required")
        if (rssLink.length === 0) throw new InvalidUserPost("Rss link is required")

        this.userId = userId
        this.postId = postId
        this.rssLink = rssLink
        this.readState = input.readState
    }
}
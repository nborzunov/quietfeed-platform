export class InvalidSubscription extends Error {
    constructor(message: string) {
        super(message)
    }
}

export class NotSubscribed extends Error {
    constructor() {
        super("User is not subscribed to this source")
    }
}

export class Subscription {
    readonly userId: string
    readonly rssLink: string

    constructor(input: { userId: string; rssLink: string }) {
        const userId = input.userId.trim()
        const rssLink = input.rssLink.trim()
        if (userId.length === 0) throw new InvalidSubscription("User id is required")
        if (rssLink.length === 0) throw new InvalidSubscription("Rss link is required")

        this.userId = userId
        this.rssLink = rssLink
    }
}
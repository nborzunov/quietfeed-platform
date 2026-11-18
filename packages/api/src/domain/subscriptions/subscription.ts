export class InvalidSubscription extends Error {
    constructor(message: string) {
        super(message)
    }
}

export class NotSubscribed extends Error {
    constructor() {
        super("You are not subscribed to this feed")
    }
}

export class AlreadySubscribed extends Error {
    constructor() {
        super("You are already subscribed to this feed")
    }
}

export class Subscription {
    readonly removedAt?: Date
    readonly subscribedAt: Date
    readonly userId: string
    readonly rssLink: string

    remove(now = new Date()): Subscription {
        return new Subscription({ ...this, removedAt: now })
    }

    constructor(input: {
        userId: string
        rssLink: string
        subscribedAt?: Date
        removedAt?: Date
    }) {
        const userId = input.userId.trim()
        const rssLink = input.rssLink.trim()
        if (userId.length === 0)
            throw new InvalidSubscription("User id is required")
        if (rssLink.length === 0)
            throw new InvalidSubscription("Rss link is required")

        this.removedAt = input.removedAt
        this.subscribedAt = input.subscribedAt ?? new Date()
        this.userId = userId
        this.rssLink = rssLink
    }
}

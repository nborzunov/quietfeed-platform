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

/** Per-Subscription Notify choice. In-app delivery is implied whenever `notify` is on. */
export type NotifyPreference = {
    notify: boolean
    /** Saved Email choice; applies only while the global Email channel is on. */
    email: boolean
}

export class Subscription {
    readonly removedAt?: Date
    readonly subscribedAt: Date
    readonly userId: string
    readonly rssLink: string
    readonly notify: boolean
    readonly notifyEmail: boolean

    remove(now = new Date()): Subscription {
        return new Subscription({ ...this, removedAt: now })
    }

    /**
     * Applies a Notify change. Turning Notify on without an explicit Email choice
     * preselects the currently enabled global channels; other changes never touch
     * the saved Email choice unless it is given.
     */
    changeNotify(
        change: { notify?: boolean; email?: boolean },
        globalEmailEnabled: boolean,
    ): Subscription {
        const notify = change.notify ?? this.notify
        let notifyEmail = change.email ?? this.notifyEmail
        if (change.email === undefined && notify && !this.notify)
            notifyEmail = globalEmailEnabled
        return new Subscription({ ...this, notify, notifyEmail })
    }

    get notifyPreference(): NotifyPreference {
        return { notify: this.notify, email: this.notifyEmail }
    }

    /** Whether a new-Post notification should also be emailed (global mask applied). */
    emailsNotifications(globalEmailEnabled: boolean): boolean {
        return this.notify && this.notifyEmail && globalEmailEnabled
    }

    constructor(input: {
        userId: string
        rssLink: string
        subscribedAt?: Date
        removedAt?: Date
        notify?: boolean
        notifyEmail?: boolean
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
        this.notify = input.notify ?? false
        this.notifyEmail = input.notifyEmail ?? false
    }
}

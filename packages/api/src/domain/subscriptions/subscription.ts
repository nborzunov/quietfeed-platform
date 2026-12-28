import {
    applyNotifyChange,
    type NotifyChange,
    type NotifyPreference,
} from "./notifyChange.js"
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

export type { NotifyPreference }

export class Subscription {
    readonly removedAt?: Date
    readonly subscribedAt: Date
    readonly userId: string
    readonly rssLink: string
    readonly notify: boolean
    readonly notifyEmail: boolean
    /** Mutes this Source's Shorts for the reader. */
    readonly hideShorts: boolean

    remove(now = new Date()): Subscription {
        return new Subscription({ ...this, removedAt: now })
    }

    /** Applies a Notify change (`applyNotifyChange`, shared with the web client). */
    changeNotify(
        change: NotifyChange,
        globalEmailEnabled: boolean,
    ): Subscription {
        const { notify, email } = applyNotifyChange(
            this.notifyPreference,
            change,
            globalEmailEnabled,
        )
        return new Subscription({ ...this, notify, notifyEmail: email })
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
        hideShorts?: boolean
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
        this.hideShorts = input.hideShorts ?? false
    }
}

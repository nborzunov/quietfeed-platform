import type { Audience } from "../sources/audience.js"
import type { Source } from "../sources/source.js"
import type { NotifyChange } from "./notifyChange.js"
import type { Subscription } from "./subscription.js"

export interface SubscriptionRepository {
    listByUser(userId: string): Promise<Subscription[]>
    listByUserWithSources(
        userId: string,
    ): Promise<{ subscription: Subscription; source: Source | null }[]>
    listActiveLinks(userIds: string[]): Promise<Map<string, Set<string>>>
    listByLink(rssLink: string): Promise<Subscription[]>
    /** The Source has a Subscription row, active or ended. */
    subscribedBefore(rssLink: string): Promise<boolean>
    /** Active Subscriptions of a Source with Notify on. */
    listNotifyByLink(rssLink: string): Promise<Subscription[]>
    /** Who follows the Source now, for how often it is checked. */
    audienceOf(rssLink: string): Promise<Audience>
    find(userId: string, rssLink: string): Promise<Subscription | null>
    create(subscription: Subscription): Promise<void>
    delete(userId: string, rssLink: string): Promise<Subscription>
    /** Stores a Notify change on an active Subscription; throws NotSubscribed otherwise. */
    saveNotify(
        userId: string,
        rssLink: string,
        change: NotifyChange,
    ): Promise<Subscription>
    /**
     * Switches Hide Shorts on an active Subscription; throws NotSubscribed
     * otherwise.
     */
    saveHideShorts(
        userId: string,
        rssLink: string,
        hide: boolean,
    ): Promise<void>
    /**
     * Who hides the Source's Shorts. Inside a transaction, none of them can
     * switch it off before it ends.
     */
    hidingShorts(rssLink: string): Promise<Set<string>>
    /** Turns Email off for one Source, including a removed Subscription so resubscribing keeps it off. */
    disableSourceEmail(userId: string, rssLink: string): Promise<void>
    /** Number of active Subscriptions with Notify on. */
    countNotify(userId: string): Promise<number>
    /** Turns Notify off on every Subscription of the user (Email choices kept); returns how many changed. */
    disableAllNotify(userId: string): Promise<number>
}

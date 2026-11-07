import type { Subscription } from "./subscription.js"

export interface SubscriptionRepository {
    listByUser(userId: string): Promise<Subscription[]>
    listByLink(rssLink: string): Promise<Subscription[]>
    find(userId: string, rssLink: string): Promise<Subscription | null>
    create(subscription: Subscription): Promise<void>
    delete(userId: string, rssLink: string): Promise<Subscription>
}

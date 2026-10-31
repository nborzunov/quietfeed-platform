import type { Subscription } from "./subscription.js"

export interface SubscriptionRepository {
    listByUser(userId: string): Promise<Subscription[]>
    find(userId: string, rssLink: string): Promise<Subscription | null>
    save(subscription: Subscription): Promise<void>
  }


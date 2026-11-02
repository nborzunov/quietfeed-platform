import type { Subscription } from "../../domain/subscriptions/subscription.js";
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js";

export class InMemorySubscriptionRepository implements SubscriptionRepository {
    private subscriptions = new Map<string, Subscription>()

    private key(userId: string, rssLink: string) {
        return `${userId}\0${rssLink}`
    }
    async listByUser(userId: string): Promise<Subscription[]> {
        return [...this.subscriptions.values()].filter((subscription) => subscription.userId === userId)
    }

    async listByLink(rssLink: string): Promise<Subscription[]> {
        return [...this.subscriptions.values()].filter((subscription) => subscription.rssLink === rssLink)
    }
    async find(userId: string, rssLink: string): Promise<Subscription | null> {
        return this.subscriptions.get(this.key(userId, rssLink)) ?? null
    }
    async create(subscription: Subscription): Promise<void> {
        this.subscriptions.set(this.key(subscription.userId, subscription.rssLink), subscription)
    }

    async delete(userId: string, rssLink: string): Promise<void> {
        this.subscriptions.delete(this.key(userId, rssLink))
    }
}
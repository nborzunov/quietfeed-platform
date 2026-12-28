import type { TopicTree } from "./topicTree.js"

export interface TopicRepository {
    /**
     * The user's Topics and the place of each active Subscription. A change
     * requests a lock inside its transaction so concurrent changes apply
     * one after the other.
     */
    load(userId: string, options?: { forUpdate: boolean }): Promise<TopicTree>
    /**
     * The Topics that hold each reader's active Subscription to the Source,
     * nearest first (`TopicTree.ancestorIds`); readers with it at the root are
     * left out.
     */
    holding(rssLink: string, userIds: string[]): Promise<Map<string, string[]>>
    /** Stores `next`, which `previous` (from `load`) became. */
    save(previous: TopicTree, next: TopicTree): Promise<void>
}

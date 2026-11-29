import type { TopicTree } from "./topicTree.js"

export interface TopicRepository {
    /**
     * The user's Topics and the place of each active Subscription. A change
     * requests a lock inside its transaction so concurrent changes apply
     * one after the other.
     */
    load(userId: string, options?: { forUpdate: boolean }): Promise<TopicTree>
    /** Stores `next`, which `previous` (from `load`) became. */
    save(previous: TopicTree, next: TopicTree): Promise<void>
}

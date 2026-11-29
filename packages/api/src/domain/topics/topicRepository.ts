import type { TopicTree } from "./topicTree.js"

export interface TopicRepository {
    /**
     * The user's Topics and the place of each active Subscription. Inside a
     * transaction it also holds the user's structure until the transaction
     * ends, so concurrent changes apply one after the other.
     */
    load(userId: string): Promise<TopicTree>
    /** Stores `next`, which `previous` (from `load`) became. */
    save(previous: TopicTree, next: TopicTree): Promise<void>
}

import type { PageRequest, Page } from "../pagination.js"
import type { Digest, DigestPreview, DigestSummary } from "./digest.js"

export interface DigestRepository {
    /**
     * Stores the Digest and its Posts unless the user already has a Digest for the
     * same period start (unique per user and period start). Returns whether it was created.
     */
    create(digest: Digest): Promise<boolean>
    /** The user's Digest with its ordered Posts, or null (also for another user's Digest). */
    findById(userId: string, digestId: string): Promise<Digest | null>
    listPreviews(userId: string, digestIds: string[]): Promise<DigestPreview[]>
    /** The Digest with the latest period, used to start the next period where it ended. */
    findLatest(userId: string): Promise<DigestSummary | null>
    /** Newest period first. */
    listByUser(userId: string, page: PageRequest): Promise<Page<DigestSummary>>
}

import type { MuteRule } from "./muteRule.js"

/** A rule as its reader sees it in Settings. */
export type ListedMuteRule = {
    rule: MuteRule
    /** Posts it mutes now. */
    mutedCount: number
    /** The Topic's name or the Source's title; absent when it has none any more. */
    scopeName?: string
}

export interface MuteRuleRepository {
    /** Newest first. */
    listByUser(userId: string): Promise<ListedMuteRule[]>
    /**
     * The reader's own rule. `forUpdate` holds it, inside a transaction, until
     * no crawl that read it is still storing Posts it mutes.
     */
    find(
        userId: string,
        ruleId: string,
        options?: { forUpdate: boolean },
    ): Promise<MuteRule | null>
    /**
     * The readers' rules that mute new Posts now. Inside a transaction they
     * can't be deleted before it ends.
     */
    listActive(userIds: string[], now: Date): Promise<MuteRule[]>
    count(userId: string): Promise<number>
    create(rule: MuteRule): Promise<void>
    save(rule: MuteRule): Promise<void>
    /** Its Posts are unmuted first (`UserPostRepository.unmuteAll`). */
    delete(userId: string, ruleId: string): Promise<void>
}

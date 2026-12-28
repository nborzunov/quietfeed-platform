import {
    muteReasonFor,
    type MuteReason,
    type MuteRule,
    type MuteText,
} from "../../domain/muting/muteRule.js"
import type { MuteRuleRepository } from "../../domain/muting/muteRuleRepository.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { TopicRepository } from "../../domain/topics/topicRepository.js"

export interface ArrivalMuteDeps {
    muteRules: Pick<MuteRuleRepository, "listActive">
    topics: Pick<TopicRepository, "holding">
    subscriptions: Pick<SubscriptionRepository, "hidingShorts">
}

/**
 * What mutes a Source's new Posts for each of these readers: their active Mute
 * rules, and Hide Shorts. Everything is read once, whatever the number of
 * Posts; call it inside the transaction that stores them.
 */
export async function arrivalMutes(
    input: { rssLink: string; userIds: string[]; now: Date },
    deps: ArrivalMuteDeps,
): Promise<(userId: string, post: MuteText) => MuteReason | undefined> {
    const { rssLink, userIds, now } = input
    if (userIds.length === 0) return () => undefined
    const rules = await deps.muteRules.listActive(userIds, now)
    const byReader = new Map<string, MuteRule[]>()
    for (const rule of rules) {
        const own = byReader.get(rule.userId)
        if (own) own.push(rule)
        else byReader.set(rule.userId, [rule])
    }
    const byTopic = rules.filter((rule) => rule.scope.kind === "topic")
    const held =
        byTopic.length > 0
            ? await deps.topics.holding(rssLink, [
                  ...new Set(byTopic.map((rule) => rule.userId)),
              ])
            : new Map<string, string[]>()
    const hiding = await deps.subscriptions.hidingShorts(rssLink)
    return (userId, post) =>
        muteReasonFor(
            {
                rules: byReader.get(userId) ?? [],
                place: { rssLink, topicIds: held.get(userId) ?? [] },
                hideShorts: hiding.has(userId),
            },
            post,
            now,
        )
}

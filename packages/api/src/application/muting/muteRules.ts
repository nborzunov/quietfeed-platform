import { randomUUID } from "node:crypto"
import {
    MAX_MUTE_RULES,
    MissingMuteRule,
    MuteRule,
    TooManyMuteRules,
    type MuteDuration,
    type MuteField,
    type MuteReason,
    type MuteScope,
} from "../../domain/muting/muteRule.js"
import { muteText } from "../../domain/muting/muteText.js"
import type {
    ListedMuteRule,
    MuteRuleRepository,
} from "../../domain/muting/muteRuleRepository.js"
import {
    mayHoldShorts,
    ShortsNotSupported,
    youtubeVideo,
} from "../../domain/sources/youtubeVideo.js"
import { NotSubscribed } from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { TopicRepository } from "../../domain/topics/topicRepository.js"
import { MissingUserPost } from "../../domain/userPosts/userPost.js"
import type {
    UnreadPost,
    UserPostRepository,
} from "../../domain/userPosts/userPostRepository.js"
import type { LiveEventLog, LiveEvents } from "../events/liveEvents.js"
import type { Transaction } from "../transaction.js"
import { announceReadChanges } from "../userPosts/userPostEvents.js"

export interface MuteRuleDeps {
    muteRules: MuteRuleRepository
    subscriptions: Pick<SubscriptionRepository, "find" | "saveHideShorts">
    topics: Pick<TopicRepository, "load">
    userPosts: UserPostRepository
    transaction: Transaction
    events: LiveEvents
    log: LiveEventLog
    now: () => Date
    newId?: () => string
}

/** Unread Posts muted at once: `batchId` undoes it as it undoes Mark all as read. */
export type MutedBatch = { batchId: string; count: number }

const PAGE = 500

export function listMuteRules(
    userId: string,
    deps: Pick<MuteRuleDeps, "muteRules">,
): Promise<ListedMuteRule[]> {
    return deps.muteRules.listByUser(userId)
}

/** The Sources a scope covers now; undefined for every Subscription. Throws for one the reader doesn't have. */
async function sourcesIn(
    userId: string,
    scope: MuteScope,
    deps: Pick<MuteRuleDeps, "subscriptions" | "topics">,
): Promise<string[] | undefined> {
    if (scope.kind === "all") return undefined
    if (scope.kind === "subscription") {
        if (!(await deps.subscriptions.find(userId, scope.rssLink)))
            throw new NotSubscribed()
        return [scope.rssLink]
    }
    const tree = await deps.topics.load(userId)
    return scope.topicId === null ? [] : tree.subscriptionsUnder(scope.topicId)
}

/** Mutes the reader's unread Posts that `matches`, page by page. */
async function muteMatching(
    input: {
        userId: string
        rssLinks: string[] | undefined
        withContent: boolean
        reason: MuteReason
        matches: (post: UnreadPost) => boolean
    },
    deps: MuteRuleDeps,
) {
    const matching: string[] = []
    let afterId: string | undefined
    for (;;) {
        const page = await deps.userPosts.unreadPage(
            input.userId,
            input.rssLinks,
            { withContent: input.withContent, afterId, limit: PAGE },
        )
        for (const post of page) if (input.matches(post)) matching.push(post.id)
        if (page.length < PAGE) break
        afterId = page.at(-1)!.id
    }
    const batchId = randomUUID()
    const changed = await deps.userPosts.muteUnread(
        input.userId,
        matching,
        { ...input.reason, at: deps.now() },
        batchId,
    )
    return { batchId, changed }
}

/** Creates the rule and mutes the unread Posts it matches. */
export async function createMuteRule(
    input: {
        userId: string
        phrase: string
        field: MuteField
        scope: MuteScope
        duration: MuteDuration
    },
    deps: MuteRuleDeps,
): Promise<{ ruleId: string; muted: MutedBatch }> {
    const rule = MuteRule.create(
        { ...input, id: (deps.newId ?? randomUUID)() },
        deps.now(),
    )
    const { batchId, changed } = await deps.transaction(async () => {
        const rssLinks = await sourcesIn(input.userId, rule.scope, deps)
        if ((await deps.muteRules.count(input.userId)) >= MAX_MUTE_RULES)
            throw new TooManyMuteRules()
        await deps.muteRules.create(rule)
        return muteMatching(
            {
                userId: input.userId,
                rssLinks,
                withContent: rule.field === "titleAndText",
                reason: { kind: "rule", ruleId: rule.id },
                matches: (post) => rule.matches(muteText(post)),
            },
            deps,
        )
    })
    await announceReadChanges(deps, input.userId, changed)
    return { ruleId: rule.id, muted: { batchId, count: changed.length } }
}

function sameScope(left: MuteScope, right: MuteScope): boolean {
    if (left.kind === "topic")
        return right.kind === "topic" && left.topicId === right.topicId
    if (left.kind === "subscription")
        return right.kind === "subscription" && left.rssLink === right.rssLink
    return right.kind === "all"
}

/** Changes what the rule does to future Posts. A scope that is gone may stay. */
export async function editMuteRule(
    input: {
        userId: string
        ruleId: string
        phrase: string
        field: MuteField
        scope: MuteScope
        /** Absent keeps the rule's end. */
        duration?: MuteDuration
    },
    deps: MuteRuleDeps,
): Promise<void> {
    await deps.transaction(async () => {
        const rule = await deps.muteRules.find(input.userId, input.ruleId, {
            forUpdate: true,
        })
        if (!rule) throw new MissingMuteRule()
        if (!sameScope(rule.scope, input.scope))
            await sourcesIn(input.userId, input.scope, deps)
        await deps.muteRules.save(rule.edit(input, deps.now()))
    })
}

/** Deletes the rule; the Posts it muted are normal read Posts again. */
export async function deleteMuteRule(
    input: { userId: string; ruleId: string },
    deps: MuteRuleDeps,
): Promise<{ unmuted: number }> {
    const changed = await deps.transaction(async () => {
        const rule = await deps.muteRules.find(input.userId, input.ruleId, {
            forUpdate: true,
        })
        if (!rule) throw new MissingMuteRule()
        const changed = await deps.userPosts.unmuteAll(input.userId, {
            ruleId: rule.id,
        })
        await deps.muteRules.delete(input.userId, rule.id)
        return changed
    })
    await announceReadChanges(deps, input.userId, changed)
    return { unmuted: changed.length }
}

/** Brings one Post back as a normal read Post. */
export async function unmutePost(
    input: { userId: string; postId: string },
    deps: MuteRuleDeps,
): Promise<void> {
    const post = await deps.userPosts.unmute(input.userId, input.postId)
    if (!post) throw new MissingUserPost(input.userId, input.postId)
    await announceReadChanges(deps, input.userId, [post])
}

/**
 * Hide Shorts for a Subscription. On, it mutes the Subscription's unread
 * Shorts; off, every Short it muted is a normal read Post again.
 */
export async function setHideShorts(
    input: { userId: string; rssLink: string; hide: boolean },
    deps: MuteRuleDeps,
): Promise<{ muted?: MutedBatch }> {
    const { userId, rssLink } = input
    if (!(await deps.subscriptions.find(userId, rssLink)))
        throw new NotSubscribed()
    if (!mayHoldShorts(rssLink)) throw new ShortsNotSupported()
    const { batchId, changed } = await deps.transaction(async () => {
        await deps.subscriptions.saveHideShorts(userId, rssLink, input.hide)
        if (!input.hide)
            return {
                batchId: undefined,
                changed: await deps.userPosts.unmuteAll(userId, {
                    shortsOf: rssLink,
                }),
            }
        return muteMatching(
            {
                userId,
                rssLinks: [rssLink],
                withContent: false,
                reason: { kind: "short" },
                // A Post stored before Shorts were told apart has its link.
                matches: ({ isShort, link }) =>
                    isShort ?? youtubeVideo(link)?.linkedAsShort ?? false,
            },
            deps,
        )
    })
    await announceReadChanges(deps, userId, changed)
    return batchId ? { muted: { batchId, count: changed.length } } : {}
}

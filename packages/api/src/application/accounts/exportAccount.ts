import {
    ACCOUNT_EXPORT_FORMAT_VERSION,
    type AccountExport,
} from "../../domain/accounts/account.js"
import type { TopicLevel } from "../../domain/topics/topicTree.js"
import type { User } from "../../domain/users/user.js"
import type { AccountDeps } from "./accountDeps.js"

export async function exportAccountData(
    user: User,
    deps: Pick<AccountDeps, "accountData" | "now">,
): Promise<AccountExport> {
    return {
        formatVersion: ACCOUNT_EXPORT_FORMAT_VERSION,
        exportedAt: deps.now().toISOString(),
        sections: await deps.accountData.collect(user),
    }
}

export type SubscribedSource = { rssLink: string; title?: string }

/** A level of the OPML export: its Topics with their own levels, then its Sources. */
export type SubscriptionOutline = {
    topics: { name: string; outline: SubscriptionOutline }[]
    sources: SubscribedSource[]
}

/**
 * The account's active Subscriptions with their Source titles, nested in their
 * Topics, each level in its organized order.
 */
export async function listSubscriptionOutline(
    user: User,
    deps: Pick<AccountDeps, "topics" | "sources">,
): Promise<SubscriptionOutline> {
    const tree = await deps.topics.load(user.id)
    const links = tree.subscriptions.map((place) => place.rssLink)
    const sources = await deps.sources.listByLinks(links)
    const titles = new Map(
        sources.map((source) => [source.rssLink, source.title]),
    )
    const outline = (level: TopicLevel): SubscriptionOutline => ({
        topics: level.topics.map((entry) => ({
            name: entry.topic.name,
            outline: outline(entry.level),
        })),
        sources: level.subscriptions.map((rssLink) => ({
            rssLink,
            title: titles.get(rssLink),
        })),
    })
    return outline(tree.outline())
}

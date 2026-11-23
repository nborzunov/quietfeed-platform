import {
    ACCOUNT_EXPORT_FORMAT_VERSION,
    type AccountExport,
} from "../../domain/accounts/account.js"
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

/** The account's active Subscriptions with their Source titles, ordered by link. */
export async function listSubscribedSources(
    user: User,
    deps: Pick<AccountDeps, "subscriptions" | "sources">,
): Promise<SubscribedSource[]> {
    const subscriptions = await deps.subscriptions.listByUser(user.id)
    const links = subscriptions.map((subscription) => subscription.rssLink)
    const sources = await deps.sources.listByLinks(links)
    const titles = new Map(
        sources.map((source) => [source.rssLink, source.title]),
    )
    return [...links]
        .sort()
        .map((rssLink) => ({ rssLink, title: titles.get(rssLink) }))
}

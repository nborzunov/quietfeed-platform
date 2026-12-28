import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { UserRepository } from "../../domain/users/userRepository.js"

export interface ReaderActiveDeps {
    users: Pick<UserRepository, "recordActivity">
    subscriptions: Pick<SubscriptionRepository, "listByUserWithSources">
    sources: Pick<SourceRepository, "bringForward">
}

/**
 * A reader opened the app: their Sources that were not checked for an hour
 * become due, so rarely checked ones are fresh soon (owner decision, #134).
 */
export async function readerActive(
    userId: string,
    now: Date,
    deps: ReaderActiveDeps,
): Promise<void> {
    await deps.users.recordActivity(userId, now)
    const followed = await deps.subscriptions.listByUserWithSources(userId)
    const links = followed.flatMap(({ source }) =>
        source?.refresh.dueForReader(now) ? [source.rssLink] : [],
    )
    await deps.sources.bringForward(links, now)
}

import type { AccountExportSections } from "../../domain/accounts/account.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { TopicRepository } from "../../domain/topics/topicRepository.js"
import type { User } from "../../domain/users/user.js"
import type { Transaction } from "../transaction.js"

/** Every stored record owned by or revealing a user, read or erased as one unit. */
export interface AccountDataStore {
    collect(user: User): Promise<AccountExportSections>
    erase(user: User): Promise<void>
}

export interface AccountMailer {
    sendAccountDeleted(email: string): Promise<void>
}

export interface AccountLog {
    info(fields: { userId: string }, message: string): void
    error(fields: { userId: string; err: unknown }, message: string): void
}

export interface AccountDeps {
    subscriptions: SubscriptionRepository
    sources: SourceRepository
    /** The Topics the OPML export nests Subscriptions in. */
    topics: Pick<TopicRepository, "load">
    accountData: AccountDataStore
    mailer: AccountMailer
    transaction: Transaction
    now: () => Date
}

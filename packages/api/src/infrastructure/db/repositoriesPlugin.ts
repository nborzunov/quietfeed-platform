import fp from "fastify-plugin"
import type { AccountDataStore } from "../../application/accounts/accountDeps.js"
import type { Transaction } from "../../application/transaction.js"
import type { DigestRepository } from "../../domain/digests/digestRepository.js"
import type { ImageAssetRepository } from "../../domain/images/imageAssetRepository.js"
import type { EmailDeliveryRepository } from "../../domain/notifications/emailDeliveryRepository.js"
import type { NotificationRepository } from "../../domain/notifications/notificationRepository.js"
import type { NotificationSettingsRepository } from "../../domain/notifications/notificationSettingsRepository.js"
import type { SessionRepository } from "../../domain/auth/sessionRepository.js"
import type { SignInCodeRepository } from "../../domain/auth/signInCodeRepository.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import type { PushDeviceRepository } from "../../domain/push/pushDeviceRepository.js"
import type { SearchChangeRepository } from "../../application/search/searchChangeRepository.js"
import type { SearchSettingsRepository } from "../../domain/search/searchSettingsRepository.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { PlatformHealthRepository } from "../../domain/sources/platformHealthRepository.js"
import type { NoticeLeaseRepository } from "../../domain/sources/noticeLeaseRepository.js"
import type { SiteWaitRepository } from "../../domain/sources/siteWaitRepository.js"
import type { SourceHistoryRepository } from "../../domain/sources/sourceHistoryRepository.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { UserRepository } from "../../domain/users/userRepository.js"
import type { ShortcutSettingsRepository } from "../../domain/shortcuts/shortcutSettingsRepository.js"
import type { TopicRepository } from "../../domain/topics/topicRepository.js"
import type { MuteRuleRepository } from "../../domain/muting/muteRuleRepository.js"
import type { ImportRunRepository } from "../../domain/imports/importRunRepository.js"
import { DatabaseHandle } from "./databaseHandle.js"
import { postgresRepositories } from "./postgresRepositories.js"

declare module "fastify" {
    interface FastifyInstance {
        repositories: {
            sources: SourceRepository
            posts: PostRepository
            subscriptions: SubscriptionRepository
            userPosts: UserPostRepository
            users: UserRepository
            signInCodes: SignInCodeRepository
            sessions: SessionRepository
            accountData: AccountDataStore
            notificationSettings: NotificationSettingsRepository
            shortcuts: ShortcutSettingsRepository
            topics: TopicRepository
            importRuns: ImportRunRepository
            muteRules: MuteRuleRepository
            notifications: NotificationRepository
            digests: DigestRepository
            emailDeliveries: EmailDeliveryRepository
            pushDevices: PushDeviceRepository
            imageAssets: ImageAssetRepository
            platformHealth: PlatformHealthRepository
            noticeLeases: NoticeLeaseRepository
            siteWaits: SiteWaitRepository
            sourceHistories: SourceHistoryRepository
            searchSettings: SearchSettingsRepository
            searchChanges: SearchChangeRepository
        }
        transaction: Transaction
    }
}

export const repositoriesPlugin = fp(
    async function repositoriesPlugin(fastify) {
        const database = new DatabaseHandle(fastify.db, fastify.pg.pool)
        fastify.decorate("repositories", postgresRepositories(database))
        fastify.decorate("transaction", (work) => database.transaction(work))
    },
    {
        name: "repositories",
        dependencies: ["database"],
    },
)

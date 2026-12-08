import fp from "fastify-plugin"
import type { AccountDataStore } from "../../application/accounts/accountDeps.js"
import { PostgresAccountDataStore } from "../accounts/postgresAccountDataStore.js"
import type { Transaction } from "../../application/transaction.js"
import type { DigestRepository } from "../../domain/digests/digestRepository.js"
import type { ImageAssetRepository } from "../../domain/images/imageAssetRepository.js"
import type { EmailDeliveryRepository } from "../../domain/notifications/emailDeliveryRepository.js"
import type { NotificationRepository } from "../../domain/notifications/notificationRepository.js"
import type { NotificationSettingsRepository } from "../../domain/notifications/notificationSettingsRepository.js"
import type { SessionRepository } from "../../domain/auth/sessionRepository.js"
import type { SignInCodeRepository } from "../../domain/auth/signInCodeRepository.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { SourceHistoryRepository } from "../../domain/sources/sourceHistoryRepository.js"
import { PostgresSourceHistoryRepository } from "../sources/postgresSourceHistoryRepository.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { UserRepository } from "../../domain/users/userRepository.js"
import { PostgresDigestRepository } from "../digests/postgresDigestRepository.js"
import { PostgresImageAssetRepository } from "../images/postgresImageAssetRepository.js"
import { PostgresEmailDeliveryRepository } from "../notifications/postgresEmailDeliveryRepository.js"
import { PostgresNotificationRepository } from "../notifications/postgresNotificationRepository.js"
import { PostgresNotificationSettingsRepository } from "../notifications/postgresNotificationSettingsRepository.js"
import type { ShortcutSettingsRepository } from "../../domain/shortcuts/shortcutSettingsRepository.js"
import type { TopicRepository } from "../../domain/topics/topicRepository.js"
import { PostgresTopicRepository } from "../topics/postgresTopicRepository.js"
import { PostgresShortcutSettingsRepository } from "../shortcuts/postgresShortcutSettingsRepository.js"
import { PostgresSessionRepository } from "../auth/postgresSessionRepository.js"
import { PostgresSignInCodeRepository } from "../auth/postgresSignInCodeRepository.js"
import { PostgresPostRepository } from "../posts/postgresPostRepository.js"
import { PostgresSourceRepository } from "../sources/postgresSourceRepository.js"
import { PostgresSubscriptionRepository } from "../subscriptions/postgresSubscriptionRepository.js"
import { PostgresUserPostRepository } from "../userPosts/postgresUserPostRepository.js"
import { PostgresUserRepository } from "../users/postgresUserRepository.js"
import { DatabaseHandle } from "./databaseHandle.js"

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
            notifications: NotificationRepository
            digests: DigestRepository
            emailDeliveries: EmailDeliveryRepository
            imageAssets: ImageAssetRepository
            sourceHistories: SourceHistoryRepository
        }
        transaction: Transaction
    }
}

export const repositoriesPlugin = fp(
    async function repositoriesPlugin(fastify) {
        const database = new DatabaseHandle(fastify.db, fastify.pg.pool)
        fastify.decorate("repositories", {
            sources: new PostgresSourceRepository(database),
            posts: new PostgresPostRepository(database),
            subscriptions: new PostgresSubscriptionRepository(database),
            userPosts: new PostgresUserPostRepository(database),
            users: new PostgresUserRepository(database),
            signInCodes: new PostgresSignInCodeRepository(database),
            sessions: new PostgresSessionRepository(database),
            accountData: new PostgresAccountDataStore(database),
            notificationSettings: new PostgresNotificationSettingsRepository(
                database,
            ),
            shortcuts: new PostgresShortcutSettingsRepository(database),
            topics: new PostgresTopicRepository(database),
            notifications: new PostgresNotificationRepository(database),
            digests: new PostgresDigestRepository(database),
            emailDeliveries: new PostgresEmailDeliveryRepository(database),
            imageAssets: new PostgresImageAssetRepository(database),
            sourceHistories: new PostgresSourceHistoryRepository(database),
        })
        fastify.decorate("transaction", (work) => database.transaction(work))
    },
    {
        name: "repositories",
        dependencies: ["database"],
    },
)

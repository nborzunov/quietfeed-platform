import { PostgresAccountDataStore } from "../accounts/postgresAccountDataStore.js"
import { PostgresSessionRepository } from "../auth/postgresSessionRepository.js"
import { PostgresSignInCodeRepository } from "../auth/postgresSignInCodeRepository.js"
import { PostgresDigestRepository } from "../digests/postgresDigestRepository.js"
import { PostgresImageAssetRepository } from "../images/postgresImageAssetRepository.js"
import { PostgresEmailDeliveryRepository } from "../notifications/postgresEmailDeliveryRepository.js"
import { PostgresImportRunRepository } from "../imports/postgresImportRunRepository.js"
import { PostgresMuteRuleRepository } from "../muting/postgresMuteRuleRepository.js"
import { PostgresNotificationRepository } from "../notifications/postgresNotificationRepository.js"
import { PostgresNotificationSettingsRepository } from "../notifications/postgresNotificationSettingsRepository.js"
import { PostgresPostRepository } from "../posts/postgresPostRepository.js"
import { PostgresPushDeviceRepository } from "../push/postgresPushDeviceRepository.js"
import { PostgresSearchChangeRepository } from "../search/postgresSearchChangeRepository.js"
import { PostgresSearchSettingsRepository } from "../search/postgresSearchSettingsRepository.js"
import { PostgresShortcutSettingsRepository } from "../shortcuts/postgresShortcutSettingsRepository.js"
import { PostgresNoticeLeaseRepository } from "../sources/postgresNoticeLeaseRepository.js"
import { PostgresPlatformHealthRepository } from "../sources/postgresPlatformHealthRepository.js"
import { PostgresSiteWaitRepository } from "../sources/postgresSiteWaitRepository.js"
import { PostgresSourceHistoryRepository } from "../sources/postgresSourceHistoryRepository.js"
import { PostgresSourceRepository } from "../sources/postgresSourceRepository.js"
import { PostgresSubscriptionRepository } from "../subscriptions/postgresSubscriptionRepository.js"
import { PostgresTopicRepository } from "../topics/postgresTopicRepository.js"
import { PostgresUserPostRepository } from "../userPosts/postgresUserPostRepository.js"
import { PostgresUserRepository } from "../users/postgresUserRepository.js"
import type { DatabaseHandle } from "./databaseHandle.js"

/** Every repository, on one database. The app and the tests both build them here. */
export function postgresRepositories(database: DatabaseHandle) {
    return {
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
        importRuns: new PostgresImportRunRepository(database),
        muteRules: new PostgresMuteRuleRepository(database),
        notifications: new PostgresNotificationRepository(database),
        digests: new PostgresDigestRepository(database),
        emailDeliveries: new PostgresEmailDeliveryRepository(database),
        pushDevices: new PostgresPushDeviceRepository(database),
        imageAssets: new PostgresImageAssetRepository(database),
        platformHealth: new PostgresPlatformHealthRepository(database),
        noticeLeases: new PostgresNoticeLeaseRepository(database),
        siteWaits: new PostgresSiteWaitRepository(database),
        sourceHistories: new PostgresSourceHistoryRepository(database),
        searchSettings: new PostgresSearchSettingsRepository(database),
        searchChanges: new PostgresSearchChangeRepository(database),
    }
}

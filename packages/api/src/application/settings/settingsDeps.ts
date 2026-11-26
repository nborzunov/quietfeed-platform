import type { NotificationSettingsRepository } from "../../domain/notifications/notificationSettingsRepository.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"

export interface SettingsDeps {
    settings: NotificationSettingsRepository
    subscriptions: SubscriptionRepository
    sources: SourceRepository
}

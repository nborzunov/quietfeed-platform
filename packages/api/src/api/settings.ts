import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod"
import {
    changeChannels,
    changeDigest,
    changeSubscriptionNotify,
    changeTimezone,
    disableAllNotify,
    getNotificationSettings,
    listSubscriptionNotify,
} from "../application/settings/notificationSettings.js"
import {
    changeSearchText,
    getSearchSettings,
    type SearchSettingsDeps,
} from "../application/settings/searchSettings.js"
import type { SettingsDeps } from "../application/settings/settingsDeps.js"
import {
    InvalidNotificationSettings,
    type DigestScheduleChange,
    type NotificationSettings,
} from "../domain/notifications/notificationSettings.js"
import type { SearchSettings } from "../domain/search/searchSettings.js"
import { NotSubscribed } from "../domain/subscriptions/subscription.js"
import {
    requireSignedIn,
    signedInUserId,
    type SessionUserId,
} from "./session.js"
import {
    disableAllNotifyContract,
    getSettingsContract,
    listSubscriptionNotifyContract,
    updateChannelsContract,
    updateDigestSettingsContract,
    updateSearchSettingsContract,
    updateSubscriptionNotifyContract,
    updateTimezoneContract,
    type NotificationSettingsView,
} from "./contracts/index.js"

export interface SettingsRouteOptions {
    deps: SettingsDeps & SearchSettingsDeps
    sessionUserId: SessionUserId
    /** The server has push keys; without them the Push channel reads as null. */
    pushAvailable: boolean
}

function view(
    settings: NotificationSettings,
    search: SearchSettings,
    pushAvailable: boolean,
): NotificationSettingsView {
    return {
        timezone: settings.timezone,
        channels: {
            email: settings.emailEnabled,
            push: pushAvailable ? settings.pushEnabled : null,
        },
        digest: {
            enabled: settings.digest.enabled,
            frequency: settings.digest.frequency,
            weekday: settings.digest.weekday,
            time: settings.digest.time,
            email: settings.digest.email,
            push: settings.digest.push,
        },
        search: { text: search.text },
    }
}

export function settingsRoutes(
    options: SettingsRouteOptions,
): FastifyPluginAsyncZod {
    const { deps } = options
    return async (app) => {
        app.addHook("preHandler", requireSignedIn(options.sessionUserId))

        /** The answer to a read or a write: every setting, as stored now. */
        const answer = async (settings: NotificationSettings) => ({
            ok: true as const,
            settings: view(
                settings,
                await getSearchSettings(settings.userId, deps),
                options.pushAvailable,
            ),
        })

        app.route({
            ...getSettingsContract,
            handler: async (request) =>
                answer(
                    await getNotificationSettings(
                        signedInUserId(request),
                        deps,
                    ),
                ),
        })

        app.route({
            ...updateTimezoneContract,
            handler: async (request, reply) => {
                try {
                    const settings = await changeTimezone(
                        {
                            userId: signedInUserId(request),
                            timezone: request.body.timezone,
                        },
                        deps,
                    )
                    return await answer(settings)
                } catch (error) {
                    if (!(error instanceof InvalidNotificationSettings))
                        throw error
                    return reply.code(400).send({
                        error: "invalid-timezone",
                    })
                }
            },
        })

        app.route({
            ...updateChannelsContract,
            handler: async (request) =>
                answer(
                    await changeChannels(
                        {
                            userId: signedInUserId(request),
                            ...request.body,
                        },
                        deps,
                    ),
                ),
        })

        app.route({
            ...updateSearchSettingsContract,
            handler: async (request) => {
                const userId = signedInUserId(request)
                await changeSearchText(
                    { userId, text: request.body.text },
                    deps,
                )
                return answer(await getNotificationSettings(userId, deps))
            },
        })

        app.route({
            ...updateDigestSettingsContract,
            handler: async (request, reply) => {
                try {
                    const settings = await changeDigest(
                        {
                            userId: signedInUserId(request),
                            // The contract has already limited weekday to 1-7.
                            change: request.body as DigestScheduleChange,
                        },
                        deps,
                    )
                    return await answer(settings)
                } catch (error) {
                    if (!(error instanceof InvalidNotificationSettings))
                        throw error
                    return reply.code(400).send({
                        error: "invalid-digest-settings",
                    })
                }
            },
        })

        app.route({
            ...listSubscriptionNotifyContract,
            handler: async (request) => ({
                ok: true as const,
                subscriptions: await listSubscriptionNotify(
                    signedInUserId(request),
                    deps,
                ),
            }),
        })

        app.route({
            ...updateSubscriptionNotifyContract,
            handler: async (request, reply) => {
                try {
                    const subscription = await changeSubscriptionNotify(
                        { userId: signedInUserId(request), ...request.body },
                        deps,
                    )
                    return { ok: true as const, subscription }
                } catch (error) {
                    if (!(error instanceof NotSubscribed)) throw error
                    return reply.code(400).send({
                        error: "not-subscribed",
                    })
                }
            },
        })

        app.route({
            ...disableAllNotifyContract,
            handler: async (request) => ({
                ok: true as const,
                disabled: await disableAllNotify(signedInUserId(request), deps),
            }),
        })
    }
}

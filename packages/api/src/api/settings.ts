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
import type { SettingsDeps } from "../application/settings/settingsDeps.js"
import {
    InvalidNotificationSettings,
    type DigestScheduleChange,
    type NotificationSettings,
} from "../domain/notifications/notificationSettings.js"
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
    updateSubscriptionNotifyContract,
    updateTimezoneContract,
    type NotificationSettingsView,
} from "./contracts/index.js"

export interface SettingsRouteOptions {
    deps: SettingsDeps
    sessionUserId: SessionUserId
}

function view(settings: NotificationSettings): NotificationSettingsView {
    return {
        timezone: settings.timezone,
        channels: { email: settings.emailEnabled },
        digest: {
            enabled: settings.digest.enabled,
            frequency: settings.digest.frequency,
            weekday: settings.digest.weekday,
            time: settings.digest.time,
            email: settings.digest.email,
        },
    }
}

export function settingsRoutes(
    options: SettingsRouteOptions,
): FastifyPluginAsyncZod {
    const { deps } = options
    return async (app) => {
        app.addHook("preHandler", requireSignedIn(options.sessionUserId))

        app.route({
            ...getSettingsContract,
            handler: async (request) => ({
                ok: true as const,
                settings: view(
                    await getNotificationSettings(
                        signedInUserId(request),
                        deps,
                    ),
                ),
            }),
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
                    return { ok: true as const, settings: view(settings) }
                } catch (error) {
                    if (!(error instanceof InvalidNotificationSettings))
                        throw error
                    return reply.code(400).send({
                        error: "invalid-timezone",
                        message: error.message,
                    })
                }
            },
        })

        app.route({
            ...updateChannelsContract,
            handler: async (request) => ({
                ok: true as const,
                settings: view(
                    await changeChannels(
                        {
                            userId: signedInUserId(request),
                            email: request.body.email,
                        },
                        deps,
                    ),
                ),
            }),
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
                    return { ok: true as const, settings: view(settings) }
                } catch (error) {
                    if (!(error instanceof InvalidNotificationSettings))
                        throw error
                    return reply.code(400).send({
                        error: "invalid-digest-settings",
                        message: error.message,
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
                        message: error.message,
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

import { z } from "zod"
import { failure, sourceKind } from "./common.js"

export const digestFrequency = z.enum(["daily", "weekly"])

/** ISO weekday: 1 = Monday … 7 = Sunday. Weekly Digests default to Friday (5). */
export const isoWeekday = z.number().int().min(1).max(7)

/** `HH:MM`, 24-hour, in the user's time zone. Defaults to `12:00`. */
export const digestTime = z
    .string()
    .regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, "Use HH:MM")

/** IANA time zone name; the server rejects unknown zones with 400 `invalid-timezone`. */
export const timezone = z.string().min(1).max(64)

export const digestSettings = z.object({
    enabled: z.boolean(),
    frequency: digestFrequency,
    weekday: isoWeekday,
    time: digestTime,
    /** Saved Digest Email choice. Applies only while `channels.email` is on (masking). */
    email: z.boolean(),
    /** Saved Digest Push choice. Applies only while `channels.push` is on (masking). */
    push: z.boolean(),
})

export const notificationSettings = z.object({
    /** Null until the browser detects it or the user picks one; schedules use UTC meanwhile. */
    timezone: timezone.nullable(),
    /**
     * Global channels. In-app is always on and not listed. `push` is null while
     * this server has no push keys: there is no Push channel to show.
     */
    channels: z.object({
        email: z.boolean(),
        push: z.boolean().nullable(),
    }),
    digest: digestSettings,
    /** Global search. `text`: also look in the text of Posts, not only their titles. */
    search: z.object({ text: z.boolean() }),
})

export type DigestFrequency = z.infer<typeof digestFrequency>
export type DigestSettings = z.infer<typeof digestSettings>
export type NotificationSettingsView = z.infer<typeof notificationSettings>

const settingsResponse = z.object({
    ok: z.literal(true),
    settings: notificationSettings,
})

/** Timezone, channels and Digest settings. */
export const getSettingsContract = {
    method: "GET",
    url: "/settings",
    schema: {
        response: { 200: settingsResponse, 401: failure },
    },
} as const

export const updateTimezoneContract = {
    method: "PUT",
    url: "/settings/timezone",
    schema: {
        body: z.object({ timezone }),
        response: { 200: settingsResponse, 400: failure, 401: failure },
    },
} as const

/** Changes only the given global channels; Digest and Subscription choices are never changed. */
export const updateChannelsContract = {
    method: "PUT",
    url: "/settings/channels",
    schema: {
        body: z
            .object({ email: z.boolean(), push: z.boolean() })
            .partial()
            .refine((value) => Object.keys(value).length > 0),
        response: { 200: settingsResponse, 400: failure, 401: failure },
    },
} as const

/** Turns searching the text of Posts on or off; it applies to the next search. */
export const updateSearchSettingsContract = {
    method: "PUT",
    url: "/settings/search",
    schema: {
        body: z.object({ text: z.boolean() }),
        response: { 200: settingsResponse, 401: failure },
    },
} as const

/** Partial update; omitted fields keep their saved values. */
export const updateDigestSettingsContract = {
    method: "PATCH",
    url: "/settings/digest",
    schema: {
        body: digestSettings
            .partial()
            .refine((value) => Object.keys(value).length > 0),
        response: { 200: settingsResponse, 400: failure, 401: failure },
    },
} as const

/** One active Subscription's Notify state. `email` and `push` are the saved choices, even while masked. */
export const subscriptionNotify = z.object({
    rssLink: z.string(),
    feedTitle: z.string().optional(),
    kind: sourceKind.optional(),
    imageUrl: z.string().optional(),
    notify: z.boolean(),
    email: z.boolean(),
    push: z.boolean(),
})

export type SubscriptionNotifyView = z.infer<typeof subscriptionNotify>

/** Every active Subscription, Notify-on first, then by title. */
export const listSubscriptionNotifyContract = {
    method: "GET",
    url: "/settings/subscriptions",
    schema: {
        response: {
            200: z.object({
                ok: z.literal(true),
                subscriptions: z.array(subscriptionNotify),
            }),
            401: failure,
        },
    },
} as const

/**
 * Changes Notify, Email and/or Push on one active Subscription. Turning Notify on
 * preselects each channel left out with the current global one. 400 `not-subscribed` otherwise.
 */
export const updateSubscriptionNotifyContract = {
    method: "PATCH",
    url: "/settings/subscriptions/notify",
    schema: {
        body: z
            .object({
                rssLink: z.string().min(1),
                notify: z.boolean().optional(),
                email: z.boolean().optional(),
                push: z.boolean().optional(),
            })
            .refine(
                (value) =>
                    value.notify !== undefined ||
                    value.email !== undefined ||
                    value.push !== undefined,
            ),
        response: {
            200: z.object({
                ok: z.literal(true),
                subscription: subscriptionNotify,
            }),
            400: failure,
            401: failure,
        },
    },
} as const

/**
 * "Turn off all Subscription notifications": Notify off everywhere, Email choices and
 * Digest untouched, no undo. `disabled` counts the active Subscriptions that changed.
 */
export const disableAllNotifyContract = {
    method: "POST",
    url: "/settings/subscriptions/notify/disable-all",
    schema: {
        response: {
            200: z.object({
                ok: z.literal(true),
                disabled: z.number().int().nonnegative(),
            }),
            401: failure,
        },
    },
} as const

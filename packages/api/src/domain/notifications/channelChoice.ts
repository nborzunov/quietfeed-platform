import type { Notification } from "./notification.js"

/**
 * Which saved choice says whether a notification also leaves the app by email
 * or push: the Digest's, or that of the Subscription that produced a new-Post
 * notification. The channel's global switch masks both.
 */
export type ChannelChoice =
    { channel: "digest" } | { channel: "source"; rssLink: string }

export function channelChoiceOf(notification: Notification): ChannelChoice {
    const target = notification.target
    if (target.type === "digest") return { channel: "digest" }
    return { channel: "source", rssLink: target.rssLink }
}

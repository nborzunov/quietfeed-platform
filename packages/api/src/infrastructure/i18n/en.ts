/**
 * English text the API writes itself: emails, exported files and what it adds
 * to stored Posts. The web app's
 * text lives in `packages/web/src/lib/i18n/en.ts`; API errors carry a code and
 * no text. Add a language with the same message keys.
 */

/** For dates and plurals inside messages. */
export const locale = "en-US" as const

const posts = (count: number) => `${count} ${count === 1 ? "Post" : "Posts"}`
const sources = (count: number) =>
    `${count} ${count === 1 ? "Source" : "Sources"}`

export const messages = {
    productName: "Media Crawler",
    /** The title inside the exported OPML file. */
    subscriptionsExport: "Media Crawler subscriptions",
    signInCode: {
        subject: "Your sign-in code",
        text: (code: string) =>
            `Your sign-in code is ${code}. It expires in ten minutes.`,
    },
    accountDeleted: {
        subject: "Your Media Crawler account was deleted",
        text: "We deleted your Media Crawler account and its data. If you didn’t ask for this, secure your email. You can sign in again to create a new account.",
    },
    footer: {
        stopSourceEmails: "Stop emails from this Source",
        stopDigestEmails: "Stop digest emails",
        manageNotifications: "Manage notifications",
        privacyPolicy: "Privacy policy",
        termsOfService: "Terms of service",
    },
    newPost: {
        from: (source: string) => `New Post from ${source}`,
        open: "Open Post",
    },
    newPosts: {
        heading: (count: number) => `${count} new Posts`,
        more: (count: number) => `+${count} more`,
        viewUnread: "View unread Posts",
    },
    /** Titles of push notifications; a new Post shows its own title under its Source. */
    push: {
        newPosts: (source: string, count: number) =>
            `${source}: ${count} new Posts`,
        digest: (frequency: "daily" | "weekly", count: number) =>
            `${frequency === "weekly" ? "Weekly" : "Daily"} digest: ${count} new ${count === 1 ? "Post" : "Posts"}`,
    },
    digest: {
        heading: (frequency: "daily" | "weekly") =>
            frequency === "weekly" ? "Your weekly Digest" : "Your daily Digest",
        posts,
        postsFrom: (postCount: number, sourceCount: number) =>
            `${posts(postCount)} from ${sources(sourceCount)}`,
        more: (count: number) => `+${count} more`,
        viewMoreInApp: "view in app",
        viewInApp: "View in app",
        untitledPost: "Untitled Post",
    },
    /** What a social Post says where its author wrote nothing to show. */
    socialPost: {
        photo: "Photo",
        video: "Video",
        audio: "Audio",
        attachment: "Attachment",
        quotePost: "Quote post",
        voteOnMastodon: "Vote on Mastodon",
        openOnTelegram: "Open on Telegram",
        postOnTelegram: "Post on Telegram",
        sticker: "Sticker",
        voteOnTelegram: "Vote on Telegram",
        openOnBluesky: "Open on Bluesky",
        hiddenByBluesky: "Post hidden by Bluesky",
        behindWarningOnBluesky: "Post behind a warning on Bluesky",
    },
} as const

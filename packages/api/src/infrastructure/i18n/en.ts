/**
 * English text the API writes itself: emails and exported files. The web app's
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
        text: "Your Media Crawler account and the data stored for it have been deleted. If you did not request this, sign in again to create a new account and secure your email.",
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
} as const

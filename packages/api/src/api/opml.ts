import type { SubscriptionOutline } from "../application/accounts/exportAccount.js"
import { exportedFeedLink } from "../domain/sources/sourceLink.js"
import { messages as m } from "../infrastructure/i18n/en.js"

/** One level's outlines: each Topic as a group around its own level, then its feeds. */
function outlines(level: SubscriptionOutline, depth: number): string[] {
    const indent = "  ".repeat(depth)
    const topics = level.topics.flatMap(({ name, outline }) => {
        const text = xml(name)
        const inner = outlines(outline, depth + 1)
        if (inner.length === 0)
            return [`${indent}<outline text="${text}" title="${text}"/>`]
        return [
            `${indent}<outline text="${text}" title="${text}">`,
            ...inner,
            `${indent}</outline>`,
        ]
    })
    const feeds = level.sources.map(({ rssLink, title }) => {
        const text = xml(title ?? rssLink)
        return `${indent}<outline type="rss" text="${text}" title="${text}" xmlUrl="${xml(exportedFeedLink(rssLink))}"/>`
    })
    return [...topics, ...feeds]
}

/** OPML 2.0, the subscription-list format feed readers import; Topics become nested groups. */
export function subscriptionsOpml(
    subscribed: SubscriptionOutline,
    createdAt: Date,
): string {
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<opml version="2.0">',
        "  <head>",
        `    <title>${xml(m.subscriptionsExport)}</title>`,
        `    <dateCreated>${createdAt.toUTCString()}</dateCreated>`,
        "  </head>",
        "  <body>",
        ...outlines(subscribed, 2),
        "  </body>",
        "</opml>",
        "",
    ].join("\n")
}

function xml(value: string): string {
    return value
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&apos;")
}

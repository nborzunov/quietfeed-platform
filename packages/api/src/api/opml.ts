import type {
    SubscribedSource,
    SubscriptionOutline,
} from "../application/accounts/exportAccount.js"
import {
    exportedFeedLink,
    sourcePageLink,
} from "../domain/sources/sourceLink.js"
import { messages as m } from "../infrastructure/i18n/en.js"

/** One level's outlines: each Topic as a group around its own level, then its Sources. */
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
    const sources = level.sources.map(
        (source) => indent + sourceOutline(source),
    )
    return [...topics, ...sources]
}

/**
 * A feed other readers follow, or a plain link when the Source has none. An
 * address that is not the Source link leaves that in an attribute of our own,
 * so that the file is enough to follow the same Source again.
 */
function sourceOutline({ rssLink, title }: SubscribedSource): string {
    const text = xml(title ?? rssLink)
    const feed = exportedFeedLink(rssLink)
    const address = feed ?? sourcePageLink(rssLink, title)
    const [type, attribute] = feed ? ["rss", "xmlUrl"] : ["link", "url"]
    const exact = address === rssLink ? "" : ` mc:sourceLink="${xml(rssLink)}"`
    return `<outline type="${type}" text="${text}" title="${text}" ${attribute}="${xml(address)}"${exact}/>`
}

/** OPML 2.0, the subscription-list format feed readers import; Topics become nested groups. */
export function subscriptionsOpml(
    subscribed: SubscriptionOutline,
    createdAt: Date,
): string {
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<opml version="2.0" xmlns:mc="urn:media-crawler:opml">',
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

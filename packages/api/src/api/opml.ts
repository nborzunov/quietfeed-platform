import type { SubscribedSource } from "../application/accounts/exportAccount.js"

/** OPML 2.0, the subscription-list format feed readers import. */
export function subscriptionsOpml(
    subscribed: SubscribedSource[],
    createdAt: Date,
): string {
    const outlines = subscribed.map(({ rssLink, title }) => {
        const text = xml(title ?? rssLink)
        return `    <outline type="rss" text="${text}" title="${text}" xmlUrl="${xml(rssLink)}"/>`
    })
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<opml version="2.0">',
        "  <head>",
        "    <title>Media Crawler subscriptions</title>",
        `    <dateCreated>${createdAt.toUTCString()}</dateCreated>`,
        "  </head>",
        "  <body>",
        ...outlines,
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

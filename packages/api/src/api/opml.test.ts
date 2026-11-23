import assert from "node:assert/strict"
import { test } from "node:test"
import { listSubscribedSources } from "../application/accounts/exportAccount.js"
import { Source } from "../domain/sources/source.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { User } from "../domain/users/user.js"
import { memoryRepositories } from "../test/support/memoryRepositories.js"
import { subscriptionsOpml } from "./opml.js"

const now = new Date("2026-11-23T12:00:00.000Z")
const user = new User({ id: "u1", email: "reader@example.com", createdAt: now })

test("the OPML export lists active Subscriptions only, escaped, with title fallback", async () => {
    const repositories = memoryRepositories({
        sources: [
            new Source({
                rssLink: "https://example.com/a.xml?x=1&y=2",
                title: 'Tom & "Jerry" <3',
                lastFetchAt: now,
            }),
            new Source({
                rssLink: "https://example.com/gone.xml",
                lastFetchAt: now,
            }),
        ],
        subscriptions: [
            new Subscription({
                userId: "u1",
                rssLink: "https://example.com/a.xml?x=1&y=2",
            }),
            new Subscription({
                userId: "u1",
                rssLink: "https://example.com/untitled.xml",
            }),
            new Subscription({
                userId: "u1",
                rssLink: "https://example.com/gone.xml",
                removedAt: now,
            }),
            new Subscription({
                userId: "u2",
                rssLink: "https://example.com/theirs.xml",
            }),
        ],
    })
    const opml = subscriptionsOpml(
        await listSubscribedSources(user, repositories),
        now,
    )
    assert.equal(
        opml,
        [
            '<?xml version="1.0" encoding="UTF-8"?>',
            '<opml version="2.0">',
            "  <head>",
            "    <title>Media Crawler subscriptions</title>",
            "    <dateCreated>Mon, 23 Nov 2026 12:00:00 GMT</dateCreated>",
            "  </head>",
            "  <body>",
            '    <outline type="rss" text="Tom &amp; &quot;Jerry&quot; &lt;3" title="Tom &amp; &quot;Jerry&quot; &lt;3" xmlUrl="https://example.com/a.xml?x=1&amp;y=2"/>',
            '    <outline type="rss" text="https://example.com/untitled.xml" title="https://example.com/untitled.xml" xmlUrl="https://example.com/untitled.xml"/>',
            "  </body>",
            "</opml>",
            "",
        ].join("\n"),
    )
})

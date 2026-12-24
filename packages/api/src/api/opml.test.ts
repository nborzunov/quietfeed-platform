import assert from "node:assert/strict"
import { test } from "node:test"
import { messages as m } from "../infrastructure/i18n/en.js"
import { listSubscriptionOutline } from "../application/accounts/exportAccount.js"
import { Source } from "../domain/sources/source.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { TopicTree } from "../domain/topics/topicTree.js"
import { User } from "../domain/users/user.js"
import { testStorage } from "../test/support/testStorage.js"
import { testUser } from "../test/support/testUser.js"
import { subscriptionsOpml } from "./opml.js"

const now = new Date("2026-11-23T12:00:00.000Z")
const user = new User({ id: "u1", email: "reader@example.com", createdAt: now })

test("the OPML export lists active Subscriptions only, escaped, with title fallback", async () => {
    const repositories = await testStorage({
        users: [user, testUser("u2")],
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
            new Source({
                rssLink: "https://example.com/untitled.xml",
                lastFetchAt: now,
            }),
            new Source({
                rssLink: "https://example.com/theirs.xml",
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
        await listSubscriptionOutline(user, repositories),
        now,
    )
    assert.equal(
        opml,
        [
            '<?xml version="1.0" encoding="UTF-8"?>',
            '<opml version="2.0">',
            "  <head>",
            `    <title>${m.subscriptionsExport}</title>`,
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

test("the OPML export writes Topics as nested outline groups in their organized order", async () => {
    const link = (name: string) => `https://example.com/${name}.xml`
    const repositories = await testStorage({
        users: [user],
        sources: ["a", "b", "c"].map(
            (name) =>
                new Source({
                    rssLink: link(name),
                    title: name.toUpperCase(),
                    lastFetchAt: now,
                }),
        ),
        subscriptions: ["a", "b", "c"].map(
            (name) => new Subscription({ userId: "u1", rssLink: link(name) }),
        ),
        topicTrees: [
            new TopicTree({
                userId: "u1",
                topics: [
                    { id: "t", parentId: null, name: "Tech & Co", position: 0 },
                    {
                        id: "p",
                        parentId: "t",
                        name: "Programming",
                        position: 0,
                    },
                    { id: "e", parentId: null, name: "Empty", position: 1 },
                ],
                subscriptions: [
                    { rssLink: link("a"), topicId: "p", position: 0 },
                    { rssLink: link("b"), topicId: "t", position: 0 },
                    { rssLink: link("c"), topicId: null, position: 0 },
                ],
            }),
        ],
    })
    const opml = subscriptionsOpml(
        await listSubscriptionOutline(user, repositories),
        now,
    )
    const body = opml.split("\n").slice(7, -3)
    assert.deepEqual(body, [
        '    <outline text="Tech &amp; Co" title="Tech &amp; Co">',
        '      <outline text="Programming" title="Programming">',
        '        <outline type="rss" text="A" title="A" xmlUrl="https://example.com/a.xml"/>',
        "      </outline>",
        '      <outline type="rss" text="B" title="B" xmlUrl="https://example.com/b.xml"/>',
        "    </outline>",
        '    <outline text="Empty" title="Empty"/>',
        '    <outline type="rss" text="C" title="C" xmlUrl="https://example.com/c.xml"/>',
    ])
})

test("Mastodon and Bluesky accounts are exported by feeds other readers can open", () => {
    const opml = subscriptionsOpml(
        {
            topics: [],
            sources: [
                {
                    rssLink: "https://mastodon.social/api/v1/accounts/13179",
                    title: "Mastodon",
                },
                { rssLink: "https://bsky.app/profile/did:plc:abc", title: "B" },
            ],
        },
        now,
    )
    assert.match(
        opml,
        /xmlUrl="https:\/\/mastodon\.social\/ap\/users\/13179\.rss"/,
    )
    assert.match(
        opml,
        /xmlUrl="https:\/\/bsky\.app\/profile\/did:plc:abc\/rss"/,
    )
})

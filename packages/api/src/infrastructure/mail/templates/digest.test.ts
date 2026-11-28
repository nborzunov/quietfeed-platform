import assert from "node:assert/strict"
import { test } from "node:test"
import type {
    EmailLinks,
    EmailRenderInput,
} from "../../../application/delivery/deliveryDeps.js"
import { Digest } from "../../../domain/digests/digest.js"
import { Post } from "../../../domain/posts/post.js"
import { Source } from "../../../domain/sources/source.js"
import { memoryRepositories } from "../../../test/support/memoryRepositories.js"
import { DIGEST_EMAIL_POST_LIMIT, digestEmailTemplate } from "./digest.js"

const now = new Date("2026-11-23T12:02:00.000Z")
const FEED = "https://example.com/feed.xml"
const CHANNEL = "https://www.youtube.com/feeds/videos.xml?channel_id=x"

function post(
    id: string,
    rssLink: string,
    title = `Title ${id}`,
    imageUrl?: string,
) {
    return new Post({
        id,
        rssLink,
        title,
        link: `https://example.com/${id}`,
        publishedAt: new Date("2026-11-22T10:00:00.000Z"),
        content: "",
        contentSnippet: `Snippet ${id}`,
        summary: "",
        imageUrl,
    })
}

const links: EmailLinks = {
    appUrl: (path) => `https://reader.example${path}`,
    manageNotificationsUrl: "https://reader.example/settings?tab=notifications",
    unsubscribeUrl: "https://reader.example/unsubscribe?token=t",
    oneClickUnsubscribeUrl: "https://api.example/unsubscribe/one-click?token=t",
}

function world(postCount = 3) {
    const extra = Array.from(
        { length: Math.max(0, postCount - 3) },
        (_, index) => post(`extra-${index}`, FEED),
    )
    const posts = [
        post(
            "a",
            FEED,
            `<b>Bold</b> & "quoted"`,
            "https://images.example/a.jpg",
        ),
        post("v", CHANNEL),
        post("b", FEED),
        ...extra,
    ]
    const digest = new Digest({
        id: "d1",
        userId: "u1",
        frequency: "daily",
        periodStart: new Date("2026-11-22T11:00:00.000Z"),
        periodEnd: new Date("2026-11-23T11:00:00.000Z"),
        createdAt: now,
        posts: posts.map((item) => ({
            postId: item.id,
            rssLink: item.rssLink,
        })),
    })
    const repositories = memoryRepositories({
        sources: [
            new Source({
                rssLink: FEED,
                title: "Feed <One>",
                imageUrl: "https://images.example/feed.png",
                lastFetchAt: now,
            }),
            new Source({
                rssLink: CHANNEL,
                title: "Channel",
                kind: "video",
                lastFetchAt: now,
            }),
        ],
        posts,
        digests: [digest],
    })
    const template = digestEmailTemplate({
        ...repositories,
        archivedImages: {
            async find(urls) {
                return new Map(
                    urls
                        .filter((url) => url === "https://images.example/a.jpg")
                        .map((url) => [
                            url,
                            {
                                urls: {
                                    "160": "https://cdn.example/a-160.webp",
                                    "480": "https://cdn.example/a-480.webp",
                                },
                            },
                        ]),
                )
            },
        },
    })
    const render = (userId = "u1", digestId = "d1") =>
        template.render({
            kind: "digest",
            subject: { digestId },
            recipient: {
                userId,
                email: "u1@example.com",
                timezone: "Europe/Ljubljana",
            },
            links,
            now,
        } satisfies EmailRenderInput<"digest">)
    return { render }
}

test("nothing to send for a missing or another user's Digest", async () => {
    const { render } = world()
    assert.equal(await render("u1", "missing"), null)
    assert.equal(await render("u2", "d1"), null)
})

test("the Digest email groups Posts by Source in Digest order and escapes Source content", async () => {
    const body = await world().render()
    assert.ok(body)
    assert.equal(body.subject, "Your daily Digest: 3 Posts")
    assert.match(body.preheader ?? "", /3 Posts from 2 Sources/)

    const html = body.html
    // Groups in order of their first Post: Feed (a, b), then Channel (v).
    const feedAt = html.indexOf("Feed &lt;One&gt;")
    const channelAt = html.indexOf(">Channel<")
    assert.ok(feedAt > 0 && channelAt > feedAt)
    assert.ok(html.indexOf("Title b") < channelAt)
    assert.ok(html.includes("&lt;b&gt;Bold&lt;/b&gt; &amp; &quot;quoted&quot;"))
    assert.ok(!html.includes("<b>Bold</b>"))

    // View in app opens the Digest page.
    assert.match(
        html,
        /href="https:\/\/reader\.example\/digests\/d1"[^>]*>View in app</,
    )
    assert.match(
        body.text,
        /View in app: https:\/\/reader\.example\/digests\/d1/,
    )
    assert.match(body.text, /Feed <One>\n- <b>Bold<\/b> & "quoted"/)
    // Titles open the Post in the app.
    assert.ok(
        html.includes(
            `href="https://reader.example/?source=${encodeURIComponent(FEED)}&amp;post=a"`,
        ),
    )
})

test("thumbnails use the archive, then the Source image, then a hosted Kind icon", async () => {
    const { html } = (await world().render())!
    // Archived variant of the Post image.
    assert.ok(html.includes(`src="https://cdn.example/a-160.webp"`))
    // Post b has no image: its Source image.
    const bRow = html.slice(
        html.indexOf("Title b") - 900,
        html.indexOf("Title b"),
    )
    assert.ok(bRow.includes(`src="https://images.example/feed.png"`))
    // The video channel has no images at all: the Kind icon from the web app.
    assert.ok(
        html.includes(`src="https://reader.example/email/kind-video.png"`),
    )
})

test(`at most ${DIGEST_EMAIL_POST_LIMIT} Posts, then "+N more — view in app"`, async () => {
    const body = (await world(DIGEST_EMAIL_POST_LIMIT + 7).render())!
    assert.equal(
        body.subject,
        `Your daily Digest: ${DIGEST_EMAIL_POST_LIMIT + 7} Posts`,
    )
    const rows = body.html.match(/data-post-row/g) ?? []
    assert.equal(rows.length, DIGEST_EMAIL_POST_LIMIT)
    assert.match(
        body.html,
        /\+7 more — <a href="https:\/\/reader\.example\/digests\/d1"[^>]*>view in app<\/a>/,
    )
    assert.match(
        body.text,
        /\+7 more — view in app: https:\/\/reader\.example\/digests\/d1/,
    )
})

test("a weekly single-Post Digest reads naturally", async () => {
    const repositories = memoryRepositories({
        sources: [
            new Source({ rssLink: FEED, title: "Feed", lastFetchAt: now }),
        ],
        posts: [post("a", FEED)],
        digests: [
            new Digest({
                id: "w1",
                userId: "u1",
                frequency: "weekly",
                periodStart: new Date("2026-11-13T11:00:00.000Z"),
                periodEnd: new Date("2026-11-20T11:00:00.000Z"),
                createdAt: now,
                posts: [{ postId: "a", rssLink: FEED }],
            }),
        ],
    })
    const body = await digestEmailTemplate(repositories).render({
        kind: "digest",
        subject: { digestId: "w1" },
        recipient: { userId: "u1", email: "u1@example.com", timezone: "UTC" },
        links,
        now,
    })
    assert.equal(body?.subject, "Your weekly Digest: 1 Post")
    // ICU versions differ in the range separator and its spacing.
    const range = new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
    })
        .formatRange(
            new Date("2026-11-13T11:00:00.000Z"),
            new Date("2026-11-20T11:00:00.000Z"),
        )
        .replace(/\s/g, " ")
    assert.ok(body?.html.includes(range), `${range} in the email`)
    assert.match(range, /^Nov 13 ?[–-] ?20$/)
    assert.match(body?.preheader ?? "", /1 Post from 1 Source/)
})

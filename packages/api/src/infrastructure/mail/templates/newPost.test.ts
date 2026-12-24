import assert from "node:assert/strict"
import { test } from "node:test"
import type { ArchivedImageReader } from "../../../application/images/archivedImages.js"
import { createNotification } from "../../../application/notifications/createNotification.js"
import { deliverEmail } from "../../../application/delivery/deliverEmail.js"
import type { NotificationTarget } from "../../../domain/notifications/notification.js"
import { Post } from "../../../domain/posts/post.js"
import { Source } from "../../../domain/sources/source.js"
import {
    deliveryWorld,
    RSS_LINK,
    USER_ID,
} from "../../../test/support/deliveryFixtures.js"
import { replacing } from "../../../test/support/testStorage.js"
import { emailTemplates } from "./index.js"
import { messages as m } from "../../i18n/en.js"
import { featuresOff } from "../../../test/support/featuresOff.js"

function post(id: string, extra: Partial<Post> = {}): Post {
    return new Post({
        id,
        rssLink: RSS_LINK,
        title: `Title ${id}`,
        link: `https://example.com/${id}`,
        publishedAt: new Date("2026-11-23T10:00:00.000Z"),
        content: "",
        contentSnippet: `Snippet of ${id}`,
        summary: "",
        ...extra,
    })
}

/** Sends one notification's email through the real templates and shared layout. */
async function send(
    target: NotificationTarget,
    options: {
        posts: Post[]
        source?: Source
        archivedImages?: ArchivedImageReader
        /** The Posts are gone by the time the email is written. */
        gone?: boolean
    },
) {
    const world = await deliveryWorld({ empty: true })
    await world.repositories.posts.saveAll(options.posts)
    if (options.source) await world.repositories.sources.save(options.source)
    const deps = {
        ...world.deliverDeps,
        templates: emailTemplates({
            ...world.repositories,
            posts: options.gone
                ? replacing(world.repositories.posts, {
                      listByIds: async () => [],
                  })
                : world.repositories.posts,
            archivedImages:
                options.archivedImages ?? featuresOff.archivedImages,
        }),
    }
    const record = await createNotification(world.notificationDeps, {
        userId: USER_ID,
        target,
    })
    assert.ok(record.delivery)
    const outcome = await deliverEmail(deps, {
        deliveryId: record.delivery.id,
        attempt: 1,
    })
    return { outcome, email: world.sent[0], world }
}

const unsubscribeLink = /href="https:\/\/reader\.example\/unsubscribe\?token=/

test("a new Post email shows the Post with its thumbnail and links to it, with both footer actions", async () => {
    const { outcome, email } = await send(
        { type: "new_post", postId: "p1", rssLink: RSS_LINK },
        {
            posts: [
                post("p1", {
                    title: "Breaking <news> & more",
                    imageUrl: "https://cdn.example/p1.jpg",
                }),
            ],
        },
    )
    assert.equal(outcome, "sent")
    assert.ok(email)
    assert.equal(email.subject, "Example Feed: Breaking <news> & more")
    assert.match(email.html, /Breaking &lt;news&gt; &amp; more/)
    assert.doesNotMatch(email.html, /<news>/)
    assert.match(email.html, /src="https:\/\/cdn\.example\/p1\.jpg"/)
    const postUrl = `https://reader.example/?${new URLSearchParams({ source: RSS_LINK, post: "p1" })}`
    assert.ok(email.html.includes(postUrl.replaceAll("&", "&amp;")))
    assert.ok(email.text.includes(`${m.newPost.open}: ${postUrl}`))
    assert.match(email.html, /Snippet of p1/)
    assert.match(email.html, unsubscribeLink)
    assert.ok(email.html.includes(m.footer.stopSourceEmails))
    assert.ok(email.html.includes(m.footer.manageNotifications))
    assert.ok(
        email.text.includes(
            `${m.footer.stopSourceEmails}: https://reader.example/unsubscribe?token=`,
        ),
    )
})

test("without a Post or Source image the email falls back to the hosted Kind icon", async () => {
    const { email } = await send(
        { type: "new_post", postId: "p1", rssLink: RSS_LINK },
        {
            posts: [post("p1")],
            source: new Source({
                rssLink: RSS_LINK,
                title: "Video Channel",
                kind: "video",
                lastFetchAt: new Date("2026-11-23T10:00:00.000Z"),
            }),
        },
    )
    assert.ok(email)
    assert.match(
        email.html,
        /src="https:\/\/reader\.example\/email\/kind-video\.png"/,
    )
    assert.doesNotMatch(email.html, /kind-posts\.png/)
})

test("archived images win over provider URLs in emails", async () => {
    const archivedImages: ArchivedImageReader = {
        async find(urls) {
            return new Map(
                urls.map((url) => [
                    url,
                    { urls: { "480": "https://images.example/p1-480.webp" } },
                ]),
            )
        },
    }
    const { email } = await send(
        { type: "new_post", postId: "p1", rssLink: RSS_LINK },
        {
            posts: [post("p1", { imageUrl: "https://cdn.example/p1.jpg" })],
            archivedImages,
        },
    )
    assert.ok(email)
    assert.match(email.html, /src="https:\/\/images\.example\/p1-480\.webp"/)
})

test("a new Post email is skipped when the Post no longer exists", async () => {
    const { outcome, email } = await send(
        { type: "new_post", postId: "gone", rssLink: RSS_LINK },
        { posts: [post("gone")], gone: true },
    )
    assert.equal(outcome, "skipped")
    assert.equal(email, undefined)
})

test("a burst email lists the first Posts, counts the rest and opens the Source filtered to unread", async () => {
    const ids = ["p1", "p2", "p3", "p4", "p5", "p6", "p7"]
    const { email } = await send(
        { type: "new_posts_burst", rssLink: RSS_LINK, postIds: ids },
        { posts: ids.map((id) => post(id)) },
    )
    assert.ok(email)
    assert.equal(email.subject, `Example Feed: ${m.newPosts.heading(7)}`)
    for (const id of ["p1", "p2", "p3", "p4", "p5"])
        assert.match(email.html, new RegExp(`Title ${id}<`))
    assert.doesNotMatch(email.html, /Title p6/)
    assert.ok(email.html.includes(m.newPosts.more(2)))
    const unreadUrl = `https://reader.example/?${new URLSearchParams({ source: RSS_LINK, unread: "1" })}`
    assert.ok(email.html.includes(unreadUrl.replaceAll("&", "&amp;")))
    assert.ok(email.text.includes(`${m.newPosts.viewUnread}: ${unreadUrl}`))
    assert.match(email.html, /kind-posts\.png/)
    assert.ok(email.html.includes(m.footer.stopSourceEmails))
    assert.ok(email.html.includes(m.footer.manageNotifications))
})

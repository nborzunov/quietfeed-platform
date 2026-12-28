import assert from "node:assert/strict"
import { test } from "node:test"
import type { EventPayloads } from "../../domain/events/payloads.js"
import { Post } from "../../domain/posts/post.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { User } from "../../domain/users/user.js"
import { NotificationSettings } from "../../domain/notifications/notificationSettings.js"
import {
    emailWorld,
    RSS_LINK,
    USER_ID,
} from "../../test/support/deliveryFixtures.js"
import type { FeedFetcher } from "../feeds/feedFetcher.js"
import { refreshSource } from "../sources/refreshSource.js"
import { subscribeToSource } from "../subscriptions/subscribeToSource.js"
import { unsubscribeFromSource } from "../subscriptions/unsubscribeFromSource.js"
import { toggleUserPostRead } from "../userPosts/toggleUserPostRead.js"
import {
    announceNotifications,
    recordSourceNotifications,
} from "./createNotification.js"
import { newPostsHook } from "./newPostNotifications.js"
import { fetchedItems } from "../../test/support/fetchedItems.js"
import { featuresOff } from "../../test/support/featuresOff.js"

const OTHER_USER = "grace"

function post(id: string): Post {
    return new Post({
        id,
        rssLink: RSS_LINK,
        title: `Title ${id}`,
        link: `https://example.com/${id}`,
        publishedAt: new Date("2026-11-23T10:00:00.000Z"),
        content: "",
        contentSnippet: "",
        summary: "",
    })
}

/**
 * emailWorld's reader (Notify + Email on) plus a second subscriber without Notify,
 * a Source feed the test controls, and refreshSource wired to the new-Post hook.
 */
async function crawlWorld(options: { notifyEmail?: boolean } = {}) {
    const world = await emailWorld({ ...options, empty: true })
    let items: Post[] = []
    let refreshes = 0
    const feeds: FeedFetcher = {
        fetch: async () => ({
            title: "Example Feed",
            fetchedAt: world.now(),
            items: fetchedItems(items),
        }),
    }
    const notify = {
        recordSourceNotifications: (
            input: Parameters<typeof recordSourceNotifications>[1],
        ) => recordSourceNotifications(world.notificationDeps, input),
        announceNotifications: (
            record: Parameters<typeof announceNotifications>[1],
        ) => announceNotifications(world.notificationDeps, record),
    }
    const deps = {
        ...featuresOff,
        ...world.repositories,
        feeds,
        newPosts: newPostsHook({
            notify,
            userPosts: world.repositories.userPosts,
            events: world.events,
            log: world.log,
        }),
    }
    return {
        ...world,
        deps,
        feed(...ids: string[]) {
            items = ids.map(post)
        },
        /** One crawl; each runs past the manual cooldown. */
        async crawl() {
            refreshes++
            await refreshSource(
                RSS_LINK,
                deps,
                "manual",
                new Date(
                    Date.parse("2026-11-24T00:00:00Z") + refreshes * 600_000,
                ),
            )
        },
        async notifications(userId = USER_ID) {
            return (
                await world.repositories.notifications.listByUser(userId, {
                    limit: 100,
                })
            ).items
        },
        /** Payloads of one event, in publishing order. */
        eventsNamed<N extends keyof EventPayloads>(
            name: N,
        ): EventPayloads[N][] {
            return world.events.published
                .filter((event) => event.name === name)
                .map((event) => event.payload as EventPayloads[N])
        },
    }
}

async function addOtherSubscriber(
    world: Awaited<ReturnType<typeof crawlWorld>>,
) {
    await world.repositories.users.save(
        new User({
            id: OTHER_USER,
            email: "grace@example.com",
            createdAt: world.now(),
        }),
    )
    await world.repositories.subscriptions.create(
        new Subscription({ userId: OTHER_USER, rssLink: RSS_LINK }),
    )
}

test("a crawl delivers individual Notifications to the Notify reader only", async () => {
    const world = await crawlWorld()
    await addOtherSubscriber(world)
    world.feed("p1", "p2")
    await world.crawl()

    const notifications = await world.notifications()
    assert.deepEqual(
        notifications
            .map((n) => n.target)
            .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
        ["p1", "p2"].map((postId) => ({
            type: "new_post",
            postId,
            rssLink: RSS_LINK,
        })),
    )
    assert.equal((await world.notifications(OTHER_USER)).length, 0)
    // Notify + Email: one delivery per notification, enqueued after commit.
    assert.equal((await world.enqueued()).length, 2)
})

test("a crawl delivers one email for a burst of new Posts", async () => {
    const world = await crawlWorld()
    world.feed("p1", "p2", "p3", "p4", "p5")
    await world.crawl()

    const notifications = await world.notifications()
    assert.equal(notifications.length, 1)
    assert.deepEqual(notifications[0]!.target, {
        type: "new_posts_burst",
        rssLink: RSS_LINK,
        postIds: ["p1", "p2", "p3", "p4", "p5"],
    })
    assert.equal((await world.enqueued()).length, 1)
})

test("crawling the same Posts again notifies nobody again", async () => {
    const world = await crawlWorld()
    world.feed("p1")
    await world.crawl()
    await world.crawl()
    world.feed("p1", "p2")
    await world.crawl()

    const notifications = await world.notifications()
    assert.deepEqual(
        notifications
            .map((n) => n.target.type === "new_post" && n.target.postId)
            .sort(),
        ["p1", "p2"],
    )
    assert.equal(world.eventsNamed("notification.created").length, 2)
})

test("posts.discovered and unread.changed reach every reader with new unread Posts, Notify or not", async () => {
    const world = await crawlWorld()
    await addOtherSubscriber(world)
    world.feed("p1", "p2")
    await world.crawl()

    const discovered = world.eventsNamed("posts.discovered")
    assert.deepEqual(
        [...discovered].sort((a, b) =>
            JSON.stringify(a).localeCompare(JSON.stringify(b)),
        ),
        [
            { userId: OTHER_USER, rssLink: RSS_LINK, postIds: ["p1", "p2"] },
            { userId: USER_ID, rssLink: RSS_LINK, postIds: ["p1", "p2"] },
        ],
    )
    const unread = world.eventsNamed("unread.changed")
    assert.deepEqual(
        unread.filter((p) => p.kind === "posts" && p.userId === OTHER_USER),
        [
            {
                userId: OTHER_USER,
                kind: "posts",
                unreadTotal: 2,
                sources: [{ rssLink: RSS_LINK, unreadCount: 2 }],
            },
        ],
    )
    assert.deepEqual(unread.filter((p) => p.kind === "notifications").at(-1), {
        userId: USER_ID,
        kind: "notifications",
        unreadCount: 2,
        unreadSequence: 1,
    })
    assert.equal(
        unread.filter(
            (p) => p.kind === "notifications" && p.userId === OTHER_USER,
        ).length,
        0,
    )
})

test("subscribing never notifies: Posts that exist when a reader subscribes start read", async () => {
    const world = await crawlWorld()
    world.feed("p1", "p2")
    await world.crawl()
    const before = (await world.notifications()).length

    await world.repositories.users.save(
        new User({
            id: OTHER_USER,
            email: "grace@example.com",
            createdAt: world.now(),
        }),
    )
    await world.repositories.notificationSettings.save(
        NotificationSettings.defaults(OTHER_USER),
    )
    await subscribeToSource(
        { rawRssLink: RSS_LINK, userId: OTHER_USER },
        {
            ...featuresOff,
            ...world.repositories,
            sourceLinks: { resolve: async (link: string) => link },
        },
    )
    await world.repositories.subscriptions.saveNotify(OTHER_USER, RSS_LINK, {
        notify: true,
        email: false,
    })
    await world.crawl()
    assert.equal((await world.notifications(OTHER_USER)).length, 0)

    world.feed("p1", "p2", "p3")
    await world.crawl()
    assert.deepEqual(
        (await world.notifications(OTHER_USER)).map((n) => n.target),
        [{ type: "new_post", postId: "p3", rssLink: RSS_LINK }],
    )
    assert.equal((await world.notifications()).length, before + 1)
})

test("resubscription gaps never notify; Notify survives and new Posts after resubscribing do", async () => {
    const world = await crawlWorld()
    world.feed("p1")
    await world.crawl()
    assert.equal((await world.notifications()).length, 1)

    await unsubscribeFromSource(
        { userId: USER_ID, rawRssLink: RSS_LINK },
        {
            ...featuresOff,
            ...world.repositories,
            sourceLinks: { resolve: async (link: string) => link },
        },
    )
    world.feed("p1", "gap1", "gap2")
    await world.crawl()
    await subscribeToSource(
        { rawRssLink: RSS_LINK, userId: USER_ID },
        {
            ...featuresOff,
            ...world.repositories,
            sourceLinks: { resolve: async (link: string) => link },
        },
    )
    assert.equal(
        (await world.repositories.subscriptions.find(USER_ID, RSS_LINK))
            ?.notify,
        true,
    )
    await world.crawl()
    assert.equal((await world.notifications()).length, 1)
    assert.equal(
        (await world.repositories.userPosts.find(USER_ID, "gap1"))?.readState,
        "read",
    )

    world.feed("p1", "gap1", "gap2", "after")
    await world.crawl()
    assert.deepEqual(
        (await world.notifications())
            .map((n) => n.target.type === "new_post" && n.target.postId)
            .sort(),
        ["after", "p1"],
    )
})

test("opening a Post marks its new_post notification read and announces the new count", async () => {
    const world = await crawlWorld()
    world.feed("p1", "p2")
    await world.crawl()
    world.events.published.length = 0

    await toggleUserPostRead(
        { userId: USER_ID, postId: "p1" },
        {
            ...featuresOff,
            ...world.repositories,
            events: world.events,
            now: world.now,
        },
    )

    const byPost = new Map(
        (await world.notifications()).map((n) => [
            n.target.type === "new_post" ? n.target.postId : "",
            n,
        ]),
    )
    assert.equal(byPost.get("p1")?.read, true)
    assert.equal(byPost.get("p2")?.read, false)
    assert.deepEqual(
        world
            .eventsNamed("unread.changed")
            .filter((e) => e.kind === "notifications"),
        [
            {
                userId: USER_ID,
                kind: "notifications",
                unreadCount: 1,
                unreadSequence: 2,
            },
        ],
    )

    // Marking it unread again leaves the notification read.
    await toggleUserPostRead(
        { userId: USER_ID, postId: "p1" },
        {
            ...featuresOff,
            ...world.repositories,
            events: world.events,
            now: world.now,
        },
    )
    assert.equal((await world.notifications()).filter((n) => n.read).length, 1)
})

test("opening one Post of a burst does not read the burst", async () => {
    const world = await crawlWorld()
    world.feed("p1", "p2", "p3", "p4")
    await world.crawl()
    world.events.published.length = 0

    await toggleUserPostRead(
        { userId: USER_ID, postId: "p2" },
        {
            ...featuresOff,
            ...world.repositories,
            events: world.events,
            now: world.now,
        },
    )

    const [burst] = await world.notifications()
    assert.equal(burst?.type, "new_posts_burst")
    assert.equal(burst?.read, false)
    // Only the Post unread counts change; the notification count does not.
    assert.equal(
        world
            .eventsNamed("unread.changed")
            .filter((e) => e.kind === "notifications").length,
        0,
    )
})

test("a reader without Email on the Subscription gets the in-app notification only", async () => {
    const world = await crawlWorld({ notifyEmail: false })
    world.feed("p1")
    await world.crawl()
    assert.equal((await world.notifications()).length, 1)
    assert.equal((await world.enqueued()).length, 0)
})

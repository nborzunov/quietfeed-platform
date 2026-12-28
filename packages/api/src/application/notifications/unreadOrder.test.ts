import assert from "node:assert/strict"
import { test } from "node:test"
import type { UnreadNotificationCount } from "../../domain/notifications/unreadCount.js"
import {
    deliveryWorld,
    RSS_LINK,
    USER_ID,
} from "../../test/support/deliveryFixtures.js"
import { replacing } from "../../test/support/testStorage.js"
import { createNotification } from "./createNotification.js"
import {
    markAllNotificationsRead,
    type NotificationReadDeps,
} from "./notificationFeed.js"

/*
 * The two races of #73: counts may leave the API in the wrong order, but the
 * one that is true now always has the highest sequence number.
 */

const newPost = {
    userId: USER_ID,
    target: { type: "new_post" as const, postId: "p1", rssLink: RSS_LINK },
}
const digestReady = {
    userId: USER_ID,
    target: {
        type: "digest" as const,
        digestId: "d1",
        postCount: 1,
        titles: ["First Post"],
    },
}

async function world() {
    const { notificationDeps: deps, events } = await deliveryWorld()
    const readDeps: NotificationReadDeps = deps
    const pushed = (): UnreadNotificationCount[] =>
        events.published.flatMap(({ name, payload }) => {
            if (name !== "unread.changed") return []
            const { unreadCount, unreadSequence } =
                payload as UnreadNotificationCount
            return [{ unreadCount, unreadSequence }]
        })
    return { deps, readDeps, pushed }
}

test("a Notification created while Mark all read answers has the newer count", async () => {
    const { deps, readDeps, pushed } = await world()
    await createNotification(deps, newPost)
    const answer = await markAllNotificationsRead(
        {
            ...readDeps,
            // It counted 0; the Notification arrives before that count leaves.
            notifications: replacing(deps.notifications, {
                async countUnread(userId) {
                    const count = await deps.notifications.countUnread(userId)
                    await createNotification(deps, digestReady)
                    return count
                },
            }),
        },
        USER_ID,
    )

    assert.deepEqual(answer, { marked: 1, unreadCount: 0, unreadSequence: 2 })
    // The stale count is pushed last, with the lower number.
    assert.deepEqual(pushed(), [
        { unreadCount: 1, unreadSequence: 1 },
        { unreadCount: 1, unreadSequence: 3 },
        { unreadCount: 0, unreadSequence: 2 },
    ])
})

test("Mark all read between counting and announcing a new Notification has the newer count", async () => {
    const { deps, readDeps, pushed } = await world()
    await createNotification(
        {
            ...deps,
            notifications: replacing(deps.notifications, {
                async countUnreadByUsers(userIds) {
                    const counts =
                        await deps.notifications.countUnreadByUsers(userIds)
                    await markAllNotificationsRead(readDeps, USER_ID)
                    return counts
                },
            }),
        },
        newPost,
    )

    assert.deepEqual(pushed(), [
        { unreadCount: 0, unreadSequence: 2 },
        { unreadCount: 1, unreadSequence: 1 },
    ])
})

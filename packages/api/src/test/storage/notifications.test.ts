import assert from "node:assert/strict"
import { Notification } from "../../domain/notifications/notification.js"
import { testUser } from "../support/testUser.js"
import {
    hoursAfter,
    PAST,
    post,
    source,
    storageScenario,
    type Scenario,
} from "./storageScenario.js"

/** Ada has three new-Post Notifications, an hour apart; Grace has one. */
async function inbox({ open, id, link }: Scenario) {
    const [ada, grace] = [id("ada"), id("grace")]
    const rssLink = link("news")
    const names = ["a", "b", "c"]
    const storage = await open({
        users: [testUser(ada), testUser(grace)],
        sources: [source(rssLink)],
        posts: names.map((name) => post(id(name), rssLink)),
    })
    const newPost = (userId: string, name: string, hours: number) =>
        new Notification({
            id: `${userId}-${name}`,
            userId,
            target: { type: "new_post", postId: id(name), rssLink },
            createdAt: hoursAfter(PAST, hours),
        })
    await storage.notifications.createMany([
        ...names.map((name, hours) => newPost(ada, name, hours)),
        newPost(grace, "a", 0),
    ])
    return { storage, ada, grace, newPost }
}

storageScenario(
    "unread Notification counts leave out read ones, for each reader",
    async (scenario) => {
        const { storage, ada, grace } = await inbox(scenario)
        const { notifications } = storage
        await notifications.markRead(ada, `${ada}-a`, PAST)
        assert.deepEqual(
            await notifications.countUnreadByUsers([ada, grace]),
            new Map([
                [ada, 2],
                [grace, 1],
            ]),
        )
        assert.equal(await notifications.countUnread(ada), 2)

        assert.equal(await notifications.markAllRead(ada, PAST), 2)
        assert.deepEqual(
            await notifications.countUnreadByUsers([ada, grace]),
            new Map([[grace, 1]]),
        )
    },
)

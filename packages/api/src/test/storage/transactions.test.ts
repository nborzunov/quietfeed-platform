import assert from "node:assert/strict"
import { markAllAsRead, postList } from "../../domain/posts/postList.js"
import { ShortcutSettings } from "../../domain/shortcuts/shortcutSettings.js"
import { SourceHistory } from "../../domain/sources/sourceHistory.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { UserPost } from "../../domain/userPosts/userPost.js"
import { testUser } from "../support/testUser.js"
import {
    PAST,
    post,
    source,
    storageScenario,
    type Scenario,
} from "./storageScenario.js"

/** Ada follows one Source with one unread Post. */
async function world({ open, id, link }: Scenario) {
    const ada = id("ada")
    const rssLink = link("news")
    const storage = await open({
        users: [testUser(ada)],
        sources: [source(rssLink)],
        posts: [post(id("a"), rssLink), post(id("b"), rssLink)],
        subscriptions: [new Subscription({ userId: ada, rssLink })],
        userPosts: [
            new UserPost({
                userId: ada,
                postId: id("a"),
                rssLink,
                readState: "unread",
            }),
        ],
    })
    const markAll = (batchId: string) =>
        storage.userPosts.markAllRead(
            markAllAsRead(
                postList({ userId: ada, scope: { list: "new" } }),
                PAST,
            ),
            batchId,
        )
    const failure = new Error("the work failed")
    /** Runs the work in a transaction that then fails. */
    const undone = (work: () => Promise<unknown>) =>
        assert.rejects(
            storage.transaction(async () => {
                await work()
                throw failure
            }),
            failure,
        )
    return { storage, ada, rssLink, markAll, undone }
}

storageScenario(
    "a failed transaction leaves nothing of what it wrote",
    async (scenario) => {
        const { storage, ada, rssLink, undone } = await world(scenario)
        const { id, link } = scenario
        const added = link("added")
        const tree = await storage.topics.load(ada)
        await undone(async () => {
            await storage.sources.save(source(added))
            await storage.posts.saveAll([post(id("new"), added)])
            await storage.subscriptions.create(
                new Subscription({ userId: ada, rssLink: added }),
            )
            await storage.userPosts.toggle(ada, id("b"), "favorite")
            await storage.sourceHistories.start(
                SourceHistory.start(rssLink, PAST),
            )
            await storage.notificationSettings.patch(ada, {
                emailEnabled: false,
            })
            await storage.shortcuts.save(
                ShortcutSettings.defaults(ada).change(
                    "subscription.refresh",
                    "shift+r",
                ),
            )
            await storage.topics.save(
                tree,
                tree
                    .createTopic({ id: id("tech"), name: "Tech" })
                    .moveSubscription(rssLink, { parentId: id("tech") }),
            )
            // The work itself sees what it wrote.
            assert.equal((await storage.topics.load(ada)).topics.length, 1)
        })

        assert.equal(await storage.sources.findByLink(added), null)
        assert.deepEqual(await storage.posts.listByIds([id("new")]), [])
        assert.equal(await storage.subscriptions.find(ada, added), null)
        assert.equal(
            (await storage.userPosts.find(ada, id("b")))?.favoriteAt,
            undefined,
        )
        assert.equal(await storage.sourceHistories.find(rssLink), null)
        assert.equal(
            (await storage.notificationSettings.find(ada))?.emailEnabled,
            true,
        )
        assert.deepEqual((await storage.shortcuts.find(ada))?.custom, {})
        assert.deepEqual(await storage.topics.load(ada), tree)
    },
)

storageScenario(
    "a failed Mark all as read or Undo leaves the earlier Undo as it was",
    async (scenario) => {
        const { storage, ada, markAll, undone } = await world(scenario)
        const { id } = scenario
        const { userPosts } = storage
        const [failed, kept] = [id("failed-batch"), id("kept-batch")]

        await undone(() => markAll(failed))
        assert.equal(await userPosts.countUnreadTotal(ada), 1)
        assert.deepEqual(await userPosts.markUnread(ada, failed), [])

        assert.equal((await markAll(kept)).length, 1)
        await undone(() => userPosts.markUnread(ada, kept))
        assert.equal(await userPosts.countUnreadTotal(ada), 0)
        assert.deepEqual(
            (await userPosts.markUnread(ada, kept)).map((row) => row.postId),
            [id("a")],
        )
    },
)

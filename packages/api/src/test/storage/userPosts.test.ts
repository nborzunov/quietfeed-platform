import assert from "node:assert/strict"
import { postList } from "../../domain/posts/postList.js"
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

/**
 * Ada follows two Sources and left a third; Grace follows the first. Ada's
 * unread Posts: two in `news`, one in `videos`, one in `left`; a Favorite in
 * `news` is read.
 */
async function readers({ open, id, link }: Scenario) {
    const [ada, grace] = [id("ada"), id("grace")]
    const [news, videos, left] = [link("news"), link("videos"), link("left")]
    const state = (
        userId: string,
        name: string,
        rssLink: string,
        fields: Partial<UserPost> = {},
    ) =>
        new UserPost({
            userId,
            postId: id(name),
            rssLink,
            readState: "unread",
            ...fields,
        })
    const storage = await open({
        users: [testUser(ada), testUser(grace)],
        sources: [news, videos, left].map(source),
        posts: [
            post(id("n1"), news),
            post(id("n2"), news),
            post(id("n3"), news),
            post(id("v1"), videos),
            post(id("l1"), left),
        ],
        subscriptions: [
            new Subscription({ userId: ada, rssLink: news }),
            new Subscription({ userId: ada, rssLink: videos }),
            new Subscription({ userId: ada, rssLink: left, removedAt: PAST }),
            new Subscription({ userId: grace, rssLink: news }),
        ],
        userPosts: [
            state(ada, "n1", news),
            state(ada, "n2", news),
            state(ada, "n3", news, { readState: "read", favoriteAt: PAST }),
            state(ada, "v1", videos),
            state(ada, "l1", left),
            state(grace, "n1", news),
            state(grace, "n3", news, { readState: "read", laterAt: PAST }),
        ],
    })
    return { storage, ada, grace, news, videos, left }
}

storageScenario(
    "a Subscription's unread count holds the reader's unread Posts only",
    async (scenario) => {
        const { storage, ada, grace, news, videos } = await readers(scenario)
        assert.deepEqual(
            await storage.userPosts.countUnreadByLinks(ada, [news, videos]),
            new Map([
                [news, 2],
                [videos, 1],
            ]),
        )
        assert.deepEqual(
            await storage.userPosts.countUnreadByLinks(grace, [news, videos]),
            new Map([[news, 1]]),
        )
    },
)

storageScenario(
    "unread totals count active Subscriptions; a Source's count includes one the reader left",
    async (scenario) => {
        const { storage, ada, grace, news, left } = await readers(scenario)
        const { userPosts } = storage
        assert.equal(await userPosts.countUnreadTotal(ada), 3)
        assert.equal(await userPosts.countUnreadTotal(grace), 1)
        assert.deepEqual(
            await userPosts.unreadByUsersForSource([ada, grace], news),
            new Map([
                [ada, { total: 3, source: 2 }],
                [grace, { total: 1, source: 1 }],
            ]),
        )
        assert.deepEqual(
            await userPosts.unreadByUsersForSource([ada], left),
            new Map([[ada, { total: 3, source: 1 }]]),
        )
    },
)

storageScenario(
    "a reader's stored states never include another reader's",
    async (scenario) => {
        const { storage, ada, grace } = await readers(scenario)
        const { id } = scenario
        const states = async (userId: string) =>
            (
                await storage.userPosts.listByPostIds(userId, [
                    id("n1"),
                    id("n2"),
                    id("n3"),
                ])
            )
                .map((row) => [row.userId, row.postId, row.readState])
                .sort()
        assert.deepEqual(await states(ada), [
            [ada, id("n1"), "unread"],
            [ada, id("n2"), "unread"],
            [ada, id("n3"), "read"],
        ])
        assert.deepEqual(await states(grace), [
            [grace, id("n1"), "unread"],
            [grace, id("n3"), "read"],
        ])
    },
)

storageScenario(
    "states are stored once: the first write wins, and the last of one batch",
    async (scenario) => {
        const { storage, ada, news } = await readers(scenario)
        const { id } = scenario
        await storage.posts.saveAll([post(id("fresh"), news)])
        const state = (name: string, readState: "read" | "unread") =>
            new UserPost({
                userId: ada,
                postId: id(name),
                rssLink: news,
                readState,
            })
        const added = await storage.userPosts.addMissing([
            state("n1", "read"),
            state("fresh", "read"),
            state("fresh", "unread"),
        ])
        assert.deepEqual(added, [state("fresh", "unread")])
        assert.equal(
            (await storage.userPosts.find(ada, id("n1")))?.readState,
            "unread",
        )
    },
)

storageScenario(
    "a state needs its reader, its Post and that Post's own Source",
    async (scenario) => {
        const { storage, grace, news, videos } = await readers(scenario)
        const { id } = scenario
        const state = (userId: string, name: string, rssLink: string) =>
            new UserPost({
                userId,
                postId: id(name),
                rssLink,
                readState: "unread",
            })
        const { userPosts } = storage
        for (const impossible of [
            state(grace, "nowhere", news),
            // Not that Source's Post.
            state(grace, "n2", videos),
            state(id("nobody"), "n1", news),
        ])
            await assert.rejects(
                // One impossible state keeps the whole batch out.
                userPosts.addMissing([state(grace, "n2", news), impossible]),
            )
        assert.equal(await userPosts.countUnreadTotal(grace), 1)
    },
)

storageScenario(
    "pages list every Post once when times are equal, whatever the case of their ids",
    async ({ open, id, link }) => {
        const ada = id("ada")
        const rssLink = link("news")
        const ids = ["a", "B", "c", "D", "b", "A"].map(id)
        const { userPosts } = await open({
            users: [testUser(ada)],
            sources: [source(rssLink)],
            posts: ids.map((postId) =>
                post(postId, rssLink, { publishedAt: PAST }),
            ),
            subscriptions: [new Subscription({ userId: ada, rssLink })],
        })
        // Which of two equal times comes first is the adapter's own order.
        const read = async (
            order: "newest" | "oldest",
            limit: number,
            cursor?: string,
        ): Promise<string[]> => {
            const { items, nextCursor } = await userPosts.listPage(
                postList({
                    userId: ada,
                    scope: { list: "subscription", rssLink },
                    order,
                }),
                { limit, cursor },
            )
            const listed = items.map((item) => item.post.id)
            return nextCursor
                ? [...listed, ...(await read(order, limit, nextCursor))]
                : listed
        }
        const newest = await read("newest", 2)
        assert.deepEqual(newest.toSorted(), ids.toSorted())
        assert.deepEqual(newest, await read("newest", 50))
        assert.deepEqual(await read("oldest", 2), newest.toReversed())
    },
)

storageScenario(
    "a search may find followed Sources, and Favorite and Later Posts of others",
    async (scenario) => {
        const { storage, ada, grace, news, videos, left } =
            await readers(scenario)
        const { id } = scenario
        const reach = async (
            userId: string,
            filters: Parameters<typeof storage.userPosts.searchableBy>[1] = {},
        ) => {
            const found = await storage.userPosts.searchableBy(userId, filters)
            return {
                rssLinks: found.rssLinks.toSorted(),
                postIds: found.postIds.toSorted(),
            }
        }
        // `l1` is only unread, and `n3` is a Favorite of a followed Source.
        assert.deepEqual(await reach(ada), {
            rssLinks: [news, videos].toSorted(),
            postIds: [],
        })
        await storage.userPosts.toggle(ada, id("l1"), "later")
        assert.deepEqual((await reach(ada)).postIds, [id("l1")])
        assert.deepEqual(await reach(ada, { rssLink: left }), {
            rssLinks: [],
            postIds: [id("l1")],
        })
        assert.deepEqual(await reach(ada, { rssLink: news }), {
            rssLinks: [news],
            postIds: [],
        })
        // These Sources have no Kind yet, which counts as Posts.
        assert.equal((await reach(ada, { kind: "posts" })).rssLinks.length, 2)
        assert.deepEqual(await reach(ada, { kind: "video" }), {
            rssLinks: [],
            postIds: [],
        })
        assert.deepEqual(await reach(grace), { rssLinks: [news], postIds: [] })
    },
)

storageScenario(
    "Posts by id come with the reader's own state; ones that are gone are left out",
    async (scenario) => {
        const { storage, ada, grace } = await readers(scenario)
        const { id } = scenario
        const listed = async (userId: string) =>
            (
                await storage.userPosts.listByIds(userId, [
                    id("n1"),
                    id("n3"),
                    id("l1"),
                    id("gone"),
                ])
            )
                .map(({ post, userPost, subscribed }) => [
                    post.id,
                    userPost.readState,
                    Boolean(userPost.favoriteAt),
                    subscribed,
                ])
                .toSorted()
        assert.deepEqual(
            await listed(ada),
            [
                [id("n1"), "unread", false, true],
                [id("n3"), "read", true, true],
                [id("l1"), "unread", false, false],
            ].toSorted(),
        )
        assert.deepEqual(
            await listed(grace),
            [
                [id("n1"), "unread", false, true],
                [id("n3"), "read", false, true],
                [id("l1"), "read", false, false],
            ].toSorted(),
        )
        assert.deepEqual(await storage.userPosts.listByIds(ada, []), [])
    },
)

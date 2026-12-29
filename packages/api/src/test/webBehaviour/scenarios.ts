import assert from "node:assert/strict"
import type { Client } from "./client.js"
import { PUSH_KEY, type World, type WorldPost } from "./world.js"

/*
 * What the web app relies on the API to do, one scenario per rule. Each runs
 * against the real routes on PostgreSQL and against the web suites' stand-in
 * server (`webBehaviour.test.ts`), and every answer and live event on the way
 * is compared too, so a scenario only asserts what it is about. When a route
 * the web app calls changes what it does, change its scenario here first; the
 * stand-in then fails until it does the same.
 */

export type Scenario = {
    name: string
    world: World
    run(api: Client): Promise<void>
}

const NEWS = "https://news.example/feed"
const BLOG = "https://blog.example/feed"
const SHOW = "https://show.example/feed"
const VIDEOS = "https://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa"

const sources: World["sources"] = [
    { rssLink: NEWS, title: "News", kind: "posts" },
    { rssLink: BLOG, title: "a blog", kind: "posts" },
    { rssLink: SHOW, title: "Show", kind: "podcast" },
]
const everySource = [{ rssLink: NEWS }, { rssLink: BLOG }, { rssLink: SHOW }]

/** A Post published on a day of November; found by a crawl an hour later. */
function post(
    postId: string,
    rssLink: string,
    day: number,
    state: Partial<WorldPost> = {},
): WorldPost {
    const date = `2026-11-${String(day).padStart(2, "0")}`
    return {
        postId,
        rssLink,
        title: `Post ${postId}`,
        publishedAt: `${date}T08:00:00.000Z`,
        foundAt: `${date}T09:00:00.000Z`,
        contentSnippet: `About ${postId}`,
        content: `<p>All about ${postId}</p>`,
        ...state,
    }
}

const library: World = {
    sources,
    subscriptions: everySource,
    posts: [
        post("n1", NEWS, 10, {
            unread: true,
            favoriteAt: "2026-11-11T08:00:00.000Z",
        }),
        post("n2", NEWS, 12, {
            unread: true,
            laterAt: "2026-11-13T08:00:00.000Z",
        }),
        post("n3", NEWS, 14),
        post("b1", BLOG, 11, {
            unread: true,
            favoriteAt: "2026-11-12T08:00:00.000Z",
            laterAt: "2026-11-12T09:00:00.000Z",
        }),
        post("s1", SHOW, 13, { unread: true }),
        post("s2", SHOW, 9, { playback: { position: 60, duration: 600 } }),
    ],
}

async function list(api: Client, query: Record<string, unknown>) {
    return api.ok("GET /feed/posts", query)
}
const ids = (page: { posts: { postId: string }[] }) =>
    page.posts.map((row) => row.postId)

/** The badge, and what the Subscription list adds up to. */
async function unread(api: Client) {
    const { unreadTotal } = await api.ok("GET /feed/unread-total")
    const { feeds } = await api.ok("GET /feed")
    const counts = Object.fromEntries(
        feeds.map((feed: { rssLink: string; unreadCount: number }) => [
            feed.rssLink,
            feed.unreadCount,
        ]),
    ) as Record<string, number>
    return { total: unreadTotal as number, counts }
}

export const scenarios: Scenario[] = [
    {
        name: "unsubscribing takes a Source's Posts out of the unread total and keeps them in Favorites and Later",
        world: library,
        async run(api) {
            assert.deepEqual(await unread(api), {
                total: 4,
                counts: { [NEWS]: 2, [BLOG]: 1, [SHOW]: 1 },
            })

            await api.ok("DELETE /feed", { rawRssLink: NEWS })

            assert.deepEqual(await unread(api), {
                total: 2,
                counts: { [BLOG]: 1, [SHOW]: 1 },
            })
            assert.deepEqual(ids(await list(api, { list: "new" })), [
                "s1",
                "b1",
            ])
            const favorites = await list(api, { list: "favorite" })
            assert.deepEqual(
                favorites.posts.map(
                    (row: WorldPost & { subscribed: boolean }) => [
                        row.postId,
                        row.subscribed,
                    ],
                ),
                [
                    ["b1", true],
                    ["n1", false],
                ],
            )
            const later = await list(api, { list: "later" })
            assert.deepEqual(ids(later), ["n2", "b1"])
            assert.equal(later.posts[0].subscribed, false)
            assert.equal(
                await api.refused("GET /feed/posts", {
                    list: "subscription",
                    rssLink: NEWS,
                }),
                "400 not-subscribed",
            )
            assert.equal(
                await api.refused("DELETE /feed", { rawRssLink: NEWS }),
                "400 not-subscribed",
            )
        },
    },
    {
        name: "Later's Length and Progress filters: the same Posts and counts, and no Post of unknown length",
        world: {
            ...library,
            posts: [
                ["a", NEWS, 1199],
                ["b", NEWS, undefined],
                ["c", SHOW, 1200],
                ["d", SHOW, 3601, 60],
                ["e", SHOW, 3600, 3500],
            ].map(([id, source, lengthSeconds, position], index) =>
                post(id as string, source as string, 10 + index, {
                    laterAt: "2026-11-20T08:00:00.000Z",
                    lengthSeconds: lengthSeconds as number | undefined,
                    ...(position
                        ? {
                              playback: {
                                  position: position as number,
                                  duration: 3600,
                              },
                          }
                        : {}),
                }),
            ),
        },
        async run(api) {
            const later = async (filters: Record<string, string>) => {
                const page = await list(api, { list: "later", ...filters })
                assert.equal(page.count, page.posts.length)
                return ids(page).join("")
            }
            assert.equal(await later({}), "edcba")
            assert.equal(await later({ length: "short" }), "a")
            assert.equal(await later({ length: "medium" }), "ec")
            assert.equal(await later({ length: "long" }), "d")
            assert.equal(await later({ progress: "not-started" }), "c")
            assert.equal(await later({ progress: "in-progress" }), "d")
            assert.equal(
                await later({ length: "short", progress: "in-progress" }),
                "",
            )
            // Only Later has them.
            const news = { list: "subscription", rssLink: NEWS }
            assert.deepEqual(
                ids(await list(api, { ...news, length: "long" })),
                ["b", "a"],
            )
        },
    },
    {
        name: "the unread among some Posts: only those asked for, and only the reader's unread ones",
        world: library,
        async run(api) {
            const unreadAmong = async (postIds: string[]) =>
                (await api.ok("POST /feed/posts/unread-among", { postIds }))
                    .unread
            assert.deepEqual(await unreadAmong(["n1", "n3", "gone"]), ["n1"])
            await api.ok("POST /feed/items/read", { postId: "n1", read: true })
            assert.deepEqual(await unreadAmong(["n1", "n2"]), ["n2"])
        },
    },
    {
        name: "a Post of an unsubscribed Source still opens and changes; reading it leaves the total alone",
        world: library,
        async run(api) {
            await api.ok("DELETE /feed", { rawRssLink: NEWS })

            const opened = await api.ok("GET /feed/post", { postId: "n1" })
            assert.equal(opened.post.content, "<p>All about n1</p>")
            assert.equal(opened.post.subscribed, false)
            // Found while the reader followed the Source, and never changed.
            await api.ok("GET /feed/post", { postId: "n3" })
            await api.ok("POST /feed/items/read", { postId: "n1", read: true })
            assert.equal((await unread(api)).total, 2)

            await api.ok("POST /feed/items/collection", {
                postId: "n1",
                collection: "favorite",
            })
            assert.deepEqual(ids(await list(api, { list: "favorite" })), ["b1"])
        },
    },
    {
        name: "subscribing again brings back unread Posts, Notify and the place among Subscriptions",
        world: {
            ...library,
            topics: [{ id: "tech", parentId: null, name: "Tech", position: 0 }],
            subscriptions: [
                { rssLink: NEWS, notify: true, email: true },
                { rssLink: BLOG, topicId: "tech" },
                { rssLink: SHOW },
            ],
        },
        async run(api) {
            const places = async () =>
                (await api.ok("GET /topics")).tree.subscriptions.map(
                    (place: { rssLink: string; topicId: string | null }) => [
                        place.rssLink,
                        place.topicId,
                    ],
                )
            for (const rawRssLink of [NEWS, BLOG]) {
                await api.ok("DELETE /feed", { rawRssLink })
                await api.ok("GET /topics")
            }
            assert.deepEqual(await places(), [[SHOW, null]])

            for (const rawRssLink of [BLOG, NEWS])
                await api.ok("POST /feed", { rawRssLink })

            assert.deepEqual((await places()).sort(), [
                [BLOG, "tech"],
                [NEWS, null],
                [SHOW, null],
            ])
            assert.equal((await unread(api)).total, 4)
            const { subscriptions } = await api.ok(
                "GET /settings/subscriptions",
            )
            assert.equal(subscriptions[0].rssLink, NEWS)
            assert.deepEqual(
                [subscriptions[0].notify, subscriptions[0].email],
                [true, true],
            )
        },
    },
    {
        name: "a Source is previewed before the first Subscription, and its Posts start read",
        world: {
            sources: [
                ...sources,
                {
                    rssLink: "https://quiet.example/feed",
                    title: "Quiet",
                    kind: "posts",
                    unfetched: true,
                },
            ],
            subscriptions: [{ rssLink: NEWS }],
            posts: [
                post("q1", "https://quiet.example/feed", 5, {
                    waiting: true,
                    foundAt: undefined,
                }),
                post("q2", "https://quiet.example/feed", 6, {
                    waiting: true,
                    foundAt: undefined,
                }),
                post("b1", BLOG, 11),
                post("b2", BLOG, 12),
            ],
        },
        async run(api) {
            const quiet = { rawRssLink: "https://quiet.example/feed" }
            assert.equal(
                await api.refused("POST /feed", quiet),
                "409 preview-required",
            )
            assert.equal(
                await api.refused("POST /feed/preview", {
                    rawRssLink: "https://nothing.example/feed",
                }),
                "422 not-a-feed",
            )
            // Tried a moment ago, so it is not tried again yet.
            assert.equal(
                await api.refused("POST /feed/preview", {
                    rawRssLink: "https://nothing.example/feed",
                }),
                "422 source-unavailable",
            )
            const preview = await api.ok("POST /feed/preview", quiet)
            assert.deepEqual(ids(preview), ["q2", "q1"])
            await api.ok("POST /feed", quiet)
            assert.equal(
                await api.refused("POST /feed", quiet),
                "409 already-subscribed",
            )
            // One another reader already follows.
            await api.ok("POST /feed/preview", { rawRssLink: BLOG })
            await api.ok("POST /feed", { rawRssLink: BLOG })

            assert.equal((await unread(api)).total, 0)
            assert.deepEqual(
                ids(await list(api, { list: "subscription", rssLink: BLOG })),
                ["b2", "b1"],
            )
            const { tree } = await api.ok("GET /topics")
            assert.deepEqual(
                tree.subscriptions.map(
                    (place: { rssLink: string }) => place.rssLink,
                ),
                [NEWS, quiet.rawRssLink, BLOG],
            )
        },
    },
    {
        name: "previewing a Source read long ago reads it again; one read just now shows what is stored",
        world: {
            sources: [
                { ...sources[0]!, lastFetchAt: "2026-11-02T10:00:00.000Z" },
                sources[1]!,
            ],
            subscriptions: [{ rssLink: NEWS }],
            posts: [
                post("n1", NEWS, 1),
                post("n2", NEWS, 2, { waiting: true, foundAt: undefined }),
                post("b1", BLOG, 1),
                post("b2", BLOG, 2, { waiting: true, foundAt: undefined }),
            ],
        },
        async run(api) {
            const preview = async (rawRssLink: string) =>
                ids(await api.ok("POST /feed/preview", { rawRssLink }))
            assert.deepEqual(await preview(NEWS), ["n2", "n1"])
            assert.equal((await unread(api)).counts[NEWS], 1)
            assert.deepEqual(await preview(BLOG), ["b1"])
        },
    },
    {
        name: "a Post toggles between read and unread, or is set to one of them",
        world: library,
        async run(api) {
            const read = (body: Record<string, unknown>) =>
                api.ok("POST /feed/items/read", body)
            assert.equal((await read({ postId: "n1" })).read, true)
            assert.equal((await read({ postId: "n1" })).read, false)
            assert.equal((await read({ postId: "n3", read: true })).read, true)
            assert.equal(
                (await read({ postId: "n3", read: false })).read,
                false,
            )
            assert.deepEqual(await unread(api), {
                total: 5,
                counts: { [NEWS]: 3, [BLOG]: 1, [SHOW]: 1 },
            })
            assert.equal(
                await api.refused("POST /feed/items/read", { postId: "nope" }),
                "404 post-not-found",
            )
            assert.equal(
                await api.refused("GET /feed/post", { postId: "nope" }),
                "404 post-not-found",
            )
        },
    },
    {
        name: "a Post of a Source the reader never followed is not theirs to open or change",
        world: {
            ...library,
            subscriptions: [{ rssLink: NEWS }],
            posts: [post("b2", BLOG, 3)],
        },
        async run(api) {
            for (const [route, input] of [
                ["GET /feed/post", {}],
                ["POST /feed/post/article", {}],
                ["POST /feed/items/read", { read: false }],
                ["POST /feed/items/collection", { collection: "later" }],
                ["POST /feed/items/playback", { position: 1, duration: 9 }],
            ] as const)
                assert.equal(
                    await api.refused(route, { postId: "b2", ...input }),
                    "404 post-not-found",
                )
        },
    },
    {
        name: "opening a Post of a Source that sends summaries starts loading its article; a podcast's or a whole one is all there is",
        world: {
            ...library,
            posts: [
                post("n1", NEWS, 10),
                post("b1", BLOG, 11, { content: "Whole text. ".repeat(200) }),
                post("s1", SHOW, 13),
            ],
        },
        async run(api) {
            const article = async (postId: string) =>
                (await api.ok("POST /feed/post/article", { postId })).article
            assert.equal(await article("n1"), "loading")
            assert.equal(await article("n1"), "loading")
            assert.equal(await article("b1"), "none")
            assert.equal(await article("s1"), "none")
        },
    },
    {
        name: "Favorites and Later take a Post in and out, whatever its read state",
        world: library,
        async run(api) {
            const toggle = (postId: string, collection: string) =>
                api.ok("POST /feed/items/collection", { postId, collection })
            assert.ok((await toggle("n3", "later")).laterAt)
            assert.ok((await toggle("n3", "favorite")).favoriteAt)
            assert.equal(
                "favoriteAt" in (await toggle("n1", "favorite")),
                false,
            )

            assert.deepEqual(ids(await list(api, { list: "later" })), [
                "n3",
                "n2",
                "b1",
            ])
            const added = await list(api, {
                list: "later",
                order: "added-oldest",
            })
            assert.deepEqual(ids(added), ["b1", "n2", "n3"])
            const favorites = await list(api, {
                list: "favorite",
                order: "favorited-newest",
            })
            assert.deepEqual(ids(favorites), ["n3", "b1"])
            assert.equal(
                await api.refused("POST /feed/items/collection", {
                    postId: "nope",
                    collection: "later",
                }),
                "404 post-not-found",
            )
        },
    },
    {
        name: "lists hold their Posts after the filters, in the order asked for, with both counts",
        world: library,
        async run(api) {
            const expectList = async (
                query: Record<string, unknown>,
                expected: string[],
                listCount: number,
            ) => {
                const page = await list(api, query)
                assert.deepEqual(ids(page), expected, JSON.stringify(query))
                assert.deepEqual(
                    [page.count, page.listCount],
                    [expected.length, listCount],
                    JSON.stringify(query),
                )
            }
            const news = { list: "subscription", rssLink: NEWS }
            await expectList({ list: "new" }, ["s1", "n2", "b1", "n1"], 4)
            await expectList({ list: "new", kind: "podcast" }, ["s1"], 4)
            await expectList({ list: "new", search: "POST N" }, ["n2", "n1"], 4)
            await expectList({ list: "new", favorites: "1" }, ["b1", "n1"], 4)
            await expectList(news, ["n3", "n2", "n1"], 3)
            await expectList({ ...news, unread: "1" }, ["n2", "n1"], 3)
            await expectList(
                { ...news, order: "oldest" },
                ["n1", "n2", "n3"],
                3,
            )
            await expectList({ list: "later", unread: "1" }, ["n2", "b1"], 2)
            // Favorites ignore the Unread filter.
            await api.ok("POST /feed/items/read", { postId: "n1", read: true })
            await expectList({ list: "favorite", unread: "1" }, ["b1", "n1"], 2)
            await expectList({ list: "favorite", source: NEWS }, ["n1"], 2)
            await expectList({ ...news, search: "nothing" }, [], 3)
            assert.equal(
                await api.refused("GET /feed/posts", {
                    list: "new",
                    order: "added-newest",
                }),
                "400 invalid-request",
            )
        },
    },
    {
        name: "a list comes in pages of 50, and continues from its end as older Posts arrive",
        world: {
            sources,
            subscriptions: [{ rssLink: NEWS }],
            posts: [
                ...Array.from({ length: 60 }, (_, index) =>
                    // Same time for each pair: the id decides between them.
                    post(
                        `p${String(index).padStart(2, "0")}`,
                        NEWS,
                        1 + Math.floor(index / 3),
                    ),
                ),
                post("undated", NEWS, 1, { publishedAt: undefined }),
            ],
        },
        async run(api) {
            const news = { list: "subscription", rssLink: NEWS }
            const first = await list(api, news)
            assert.equal(first.posts.length, 50)
            assert.deepEqual([first.count, first.listCount], [61, 61])
            assert.equal(first.posts[0].postId, "p59")
            assert.equal(first.endCursor, first.nextCursor)

            const second = await list(api, {
                ...news,
                cursor: first.nextCursor,
            })
            assert.equal(second.posts.length, 11)
            assert.equal(second.posts.at(-1).postId, "undated")
            assert.equal(second.posts.at(-1).pubDate, "")
            assert.equal(second.nextCursor, null)
            assert.equal("count" in second, false)

            const end = await list(api, { ...news, cursor: second.endCursor })
            assert.deepEqual(end.posts, [])
            assert.equal(end.endCursor, second.endCursor)
            assert.equal(
                await api.refused("GET /feed/posts", { ...news, cursor: "7" }),
                "400 invalid-cursor",
            )
            const empty = await list(api, { list: "later" })
            assert.deepEqual([empty.nextCursor, empty.endCursor], [null, null])
        },
    },
    {
        name: "Mark all as read covers the filtered list as it loaded; Undo restores what it changed",
        world: {
            ...library,
            posts: [
                ...library.posts!,
                post("n9", NEWS, 20, { waiting: true, foundAt: undefined }),
            ],
        },
        async run(api) {
            const { foundBefore } = await list(api, { list: "new" })
            await api.ok("POST /feed/refresh", { rawRssLink: NEWS })
            const marked = await api.ok("POST /feed/posts/read", {
                list: "new",
                kind: "posts",
                foundBefore,
            })
            assert.equal(marked.count, 3)
            // The podcast is filtered out, and n9 came after the list loaded.
            assert.deepEqual(ids(await list(api, { list: "new" })), [
                "n9",
                "s1",
            ])

            // Changed since, so Undo leaves it as the reader set it.
            await api.ok("POST /feed/items/read", { postId: "n1", read: true })
            const { batchId } = marked
            const undone = await api.ok("POST /feed/posts/unread", { batchId })
            assert.equal(undone.count, 2)
            assert.deepEqual(await unread(api), {
                total: 4,
                counts: { [NEWS]: 2, [BLOG]: 1, [SHOW]: 1 },
            })
            const again = await api.ok("POST /feed/posts/unread", { batchId })
            assert.equal(again.count, 0)
        },
    },
    {
        name: "only the latest Mark all as read that changed something can be undone",
        world: library,
        async run(api) {
            const mark = async (rssLink: string) =>
                api.ok("POST /feed/posts/read", {
                    list: "subscription",
                    rssLink,
                    foundBefore: "2026-12-01T00:00:00.000Z",
                })
            const undo = async (batchId: string) =>
                (await api.ok("POST /feed/posts/unread", { batchId })).count
            const news = await mark(NEWS)
            const blog = await mark(BLOG)
            assert.equal((await mark(BLOG)).count, 0)
            assert.equal(await undo(news.batchId), 0)
            assert.equal(await undo(blog.batchId), 1)
            assert.equal((await unread(api)).total, 2)
            for (const list of ["favorite", "later"])
                assert.equal(
                    await api.refused("POST /feed/posts/read", {
                        list,
                        foundBefore: "2026-12-01T00:00:00.000Z",
                    }),
                    "400 invalid-request",
                )
        },
    },
    {
        name: "playback that crosses about 90% reads the Post once; articles keep no position",
        world: {
            ...library,
            notifications: [
                {
                    notificationId: "about-s1",
                    createdAt: "2026-11-13T09:00:00.000Z",
                    rssLink: SHOW,
                    postId: "s1",
                },
            ],
        },
        async run(api) {
            const save = async (position: number, postId = "s1") => {
                const saved = await api.ok("POST /feed/items/playback", {
                    postId,
                    position,
                    duration: 600,
                })
                return [saved.read, saved.finished]
            }
            assert.deepEqual(await save(300), [false, false])
            assert.deepEqual(await save(550), [true, true])
            assert.equal(
                (await api.ok("GET /notifications/unread-count")).unreadCount,
                0,
            )
            assert.deepEqual(await save(560), [true, false])
            // Marked unread again, it stays unread while it plays on.
            await api.ok("POST /feed/items/read", { postId: "s1", read: false })
            assert.deepEqual(await save(580), [false, false])
            assert.deepEqual(await save(590, "s2"), [true, false])
            const { posts } = await list(api, {
                list: "subscription",
                rssLink: SHOW,
            })
            assert.deepEqual(posts[0].playback, {
                position: 580,
                duration: 600,
            })
            for (const [postId, position] of [
                ["n1", 10],
                ["s1", 700],
            ] as const)
                assert.equal(
                    await api.refused("POST /feed/items/playback", {
                        postId,
                        position,
                        duration: 600,
                    }),
                    "400 invalid-request",
                )
        },
    },
    {
        name: "Topics are created, renamed, moved and deleted; a deleted one leaves its Subscriptions",
        world: library,
        async run(api) {
            const start = (await api.ok("GET /topics")).tree
            assert.equal(
                (await api.ok("GET /topics")).tree.revision,
                start.revision,
            )
            const topic = (
                tree: { topics: { id: string; name: string }[] },
                name: string,
            ) => tree.topics.find((entry) => entry.name === name)!.id
            const tech = topic(
                (
                    await api.ok("POST /topics", {
                        name: " Tech ",
                        parentId: null,
                        rssLink: NEWS,
                    })
                ).tree,
                "Tech",
            )
            const web = topic(
                (await api.ok("POST /topics", { name: "Web", parentId: tech }))
                    .tree,
                "Web",
            )
            await api.ok("POST /topics/subscriptions/move", {
                rssLink: BLOG,
                parentId: web,
            })
            assert.deepEqual(
                ids(await list(api, { list: "topic", topicId: tech })),
                ["n3", "n2", "b1", "n1"],
            )
            await api.ok(`PATCH /topics/${web}`, { name: "Sites" })
            await api.ok(`POST /topics/${web}/move`, {
                parentId: null,
                index: 0,
            })
            assert.deepEqual(
                ids(await list(api, { list: "topic", topicId: web })),
                ["b1"],
            )
            assert.equal(
                await api.refused(`POST /topics/${tech}/move`, {
                    parentId: tech,
                }),
                "400 invalid-topic",
            )
            assert.equal(
                await api.refused(`PATCH /topics/${tech}`, { name: " " }),
                "400 invalid-topic",
            )
            assert.equal(
                await api.refused("POST /topics/subscriptions/move", {
                    rssLink: "https://nothing.example/feed",
                    parentId: null,
                }),
                "400 not-subscribed",
            )
            const { tree } = await api.ok(`DELETE /topics/${web}`)
            assert.equal(tree.subscriptions.length, 3)
            assert.equal(
                await api.refused("GET /feed/posts", {
                    list: "topic",
                    topicId: web,
                }),
                "404 topic-not-found",
            )
        },
    },
    {
        name: "a structure is saved as a whole, unless the Topics changed after it was opened",
        world: {
            ...library,
            topics: [
                { id: "tech", parentId: null, name: "Tech", position: 0 },
                { id: "art", parentId: "tech", name: "Art", position: 0 },
            ],
            subscriptions: [
                { rssLink: NEWS, topicId: "art" },
                { rssLink: BLOG },
                { rssLink: SHOW },
            ],
        },
        async run(api) {
            const { tree } = await api.ok("GET /topics")
            const draft = {
                revision: tree.revision,
                topics: [
                    { id: "draft-1", parentId: null, name: "Fresh" },
                    { id: "tech", parentId: "draft-1", name: "Technology" },
                ],
                subscriptions: [
                    { rssLink: SHOW, topicId: "draft-1" },
                    { rssLink: BLOG, topicId: null },
                ],
                deletedTopicIds: ["art"],
            }
            const saved = (await api.ok("PUT /topics", draft)).tree
            assert.deepEqual(
                saved.topics.map((topic: { name: string }) => topic.name),
                ["Fresh", "Technology"],
            )
            // Not in the draft: it moved up from the deleted Topic.
            assert.equal(
                saved.subscriptions.find(
                    (place: { rssLink: string }) => place.rssLink === NEWS,
                ).topicId,
                "tech",
            )
            assert.equal(
                await api.refused("PUT /topics", draft),
                "409 stale-topic-structure",
            )
        },
    },
    {
        name: "an ended Subscription returns to the root when its Topic was deleted meanwhile",
        world: {
            ...library,
            topics: [{ id: "tech", parentId: null, name: "Tech", position: 0 }],
            subscriptions: [
                { rssLink: NEWS, topicId: "tech" },
                { rssLink: BLOG },
            ],
        },
        async run(api) {
            await api.ok("DELETE /feed", { rawRssLink: NEWS })
            await api.ok("DELETE /topics/tech")
            await api.ok("POST /feed", { rawRssLink: NEWS })
            const { tree } = await api.ok("GET /topics")
            assert.deepEqual(
                tree.subscriptions.map(
                    (place: { topicId: string | null }) => place.topicId,
                ),
                [null, null],
            )
        },
    },
    {
        name: "Notify preselects the global Email channel and keeps the saved choice after that",
        world: library,
        async run(api) {
            const change = async (body: Record<string, unknown>) => {
                const { subscription } = await api.ok(
                    "PATCH /settings/subscriptions/notify",
                    body,
                )
                return [subscription.notify, subscription.email]
            }
            assert.deepEqual(await change({ rssLink: SHOW, notify: true }), [
                true,
                true,
            ])
            await api.ok("PUT /settings/channels", { email: false })
            assert.deepEqual(await change({ rssLink: NEWS, notify: true }), [
                true,
                false,
            ])
            assert.deepEqual(await change({ rssLink: NEWS, email: true }), [
                true,
                true,
            ])
            assert.deepEqual(await change({ rssLink: NEWS, notify: true }), [
                true,
                true,
            ])
            const { subscriptions } = await api.ok(
                "GET /settings/subscriptions",
            )
            assert.deepEqual(
                subscriptions.map(
                    (row: { feedTitle: string }) => row.feedTitle,
                ),
                ["News", "Show", "a blog"],
            )

            await api.ok("DELETE /feed", { rawRssLink: SHOW })
            assert.equal(
                await api.refused("PATCH /settings/subscriptions/notify", {
                    rssLink: SHOW,
                    notify: false,
                }),
                "400 not-subscribed",
            )
            const off = await api.ok(
                "POST /settings/subscriptions/notify/disable-all",
            )
            assert.equal(off.disabled, 1)
            // Resubscribing does not bring Notify back.
            await api.ok("POST /feed", { rawRssLink: SHOW })
            const { feeds } = await api.ok("GET /feed")
            assert.ok(feeds.every((feed: { notify: boolean }) => !feed.notify))
        },
    },
    {
        name: "Push is a channel of its own: Notify preselects it only while it is on, and turning it off keeps every choice",
        world: library,
        async run(api) {
            const change = async (body: Record<string, unknown>) => {
                const { subscription } = await api.ok(
                    "PATCH /settings/subscriptions/notify",
                    body,
                )
                return [
                    subscription.notify,
                    subscription.email,
                    subscription.push,
                ]
            }
            assert.deepEqual(await change({ rssLink: SHOW, notify: true }), [
                true,
                true,
                false,
            ])
            const { settings } = await api.ok("PUT /settings/channels", {
                push: true,
            })
            assert.deepEqual(settings.channels, { email: true, push: true })
            assert.deepEqual(await change({ rssLink: NEWS, notify: true }), [
                true,
                true,
                true,
            ])
            await api.ok("PATCH /settings/digest", { push: true })
            await api.ok("PUT /settings/channels", { push: false })
            assert.deepEqual(await change({ rssLink: NEWS, email: false }), [
                true,
                false,
                true,
            ])
            assert.equal(
                (await api.ok("GET /settings")).settings.digest.push,
                true,
            )
            const { feeds } = await api.ok("GET /feed")
            assert.deepEqual(
                feeds
                    .filter((feed: { notifyPush: boolean }) => feed.notifyPush)
                    .map((feed: { rssLink: string }) => feed.rssLink),
                [NEWS],
            )
        },
    },
    {
        name: "a browser registers for Push once and can be removed",
        world: library,
        async run(api) {
            const laptop = {
                endpoint: "https://push.example/laptop",
                keys: {
                    p256dh: PUSH_KEY,
                    auth: "AAAAAAAAAAAAAAAAAAAAAA",
                },
            }
            assert.deepEqual((await api.ok("GET /push/devices")).devices, [])
            await api.ok("PUT /push/devices", laptop)
            await api.ok("PUT /push/devices", {
                ...laptop,
                endpoint: "https://push.example/phone",
            })
            await api.ok("PUT /push/devices", laptop)
            const { devices } = await api.ok("GET /push/devices")
            assert.deepEqual(
                devices.map((device: { endpoint: string }) => device.endpoint),
                ["https://push.example/laptop", "https://push.example/phone"],
            )
            assert.equal(
                await api.refused("PUT /push/devices", {
                    ...laptop,
                    endpoint: "http://push.example/laptop",
                }),
                "400 invalid-push-device",
            )
            await api.ok(`DELETE /push/devices/${devices[0].deviceId}`)
            const left = await api.ok("GET /push/devices")
            assert.equal(left.devices.length, 1)
        },
    },
    {
        name: "Digest settings, the time zone and shortcuts are saved one change at a time",
        world: library,
        async run(api) {
            await api.ok("GET /settings")
            await api.ok("PUT /settings/timezone", { timezone: "Europe/Paris" })
            assert.equal(
                await api.refused("PUT /settings/timezone", {
                    timezone: "Mars",
                }),
                "400 invalid-timezone",
            )
            const { settings } = await api.ok("PATCH /settings/digest", {
                enabled: true,
                weekday: 2,
            })
            assert.equal(settings.digest.time, "12:00")
            const titlesOnly = await api.ok("PUT /settings/search", {
                text: false,
            })
            assert.equal(titlesOnly.settings.search.text, false)

            const key = "PUT /settings/shortcuts/post.next"
            await api.ok("GET /settings/shortcuts")
            await api.ok(key, { binding: "x" })
            assert.equal(
                await api.refused(key, { binding: "m" }),
                "409 shortcut-conflict",
            )
            assert.equal(
                await api.refused(key, { binding: "tab" }),
                "400 shortcut-reserved",
            )
            assert.equal(
                await api.refused(key, { binding: "nonsense" }),
                "400 invalid-shortcut",
            )
            await api.ok("PUT /settings/shortcuts/post.later", { binding: "z" })
            await api.ok("DELETE /settings/shortcuts/post.next")
            assert.equal(
                await api.refused("DELETE /settings/shortcuts/no.such"),
                "400 invalid-shortcut",
            )
            const all = await api.ok("DELETE /settings/shortcuts")
            assert.deepEqual(all.shortcuts.custom, {})
        },
    },
    {
        name: "opening or reading a Post reads its Notification; a burst is read only by itself",
        world: {
            ...library,
            notifications: [
                {
                    notificationId: "burst",
                    createdAt: "2026-11-15T09:00:00.000Z",
                    rssLink: NEWS,
                    postIds: ["n1", "n2", "n3", "n4"],
                },
                {
                    notificationId: "about-n1",
                    createdAt: "2026-11-14T09:00:00.000Z",
                    rssLink: NEWS,
                    postId: "n1",
                },
                {
                    notificationId: "about-b1",
                    createdAt: "2026-11-13T09:00:00.000Z",
                    rssLink: BLOG,
                    postId: "b1",
                },
                {
                    notificationId: "about-n2",
                    createdAt: "2026-11-12T09:00:00.000Z",
                    readAt: "2026-11-12T10:00:00.000Z",
                    rssLink: NEWS,
                    postId: "n2",
                },
            ],
        },
        async run(api) {
            const count = async () =>
                (await api.ok("GET /notifications/unread-count")).unreadCount
            const first = await api.ok("GET /notifications", { limit: "3" })
            assert.equal(first.unreadCount, 3)
            const rest = await api.ok("GET /notifications", {
                limit: "3",
                cursor: first.nextCursor,
            })
            assert.equal(rest.notifications[0].notificationId, "about-n2")
            assert.deepEqual(
                [
                    rest.nextCursor,
                    "unreadCount" in rest,
                    "unreadSequence" in rest,
                ],
                [null, false, false],
            )

            await api.ok("POST /notifications/read-by-post", { postId: "n1" })
            await api.ok("POST /notifications/read-by-post", { postId: "n1" })
            assert.equal(await count(), 2)
            await api.ok("POST /feed/items/read", { postId: "b1", read: true })
            assert.equal(await count(), 1)
            const burst = "POST /notifications/burst/read"
            const readAt = (await api.ok(burst)).readAt
            assert.equal((await api.ok(burst)).readAt, readAt)
            assert.equal(await count(), 0)
            assert.equal(
                await api.refused("POST /notifications/nope/read"),
                "404 notification-not-found",
            )
        },
    },
    {
        name: "Mark all read reads every Notification, and leaves the Posts alone",
        world: {
            ...library,
            notifications: ["n1", "n2"].map((postId, index) => ({
                notificationId: `about-${postId}`,
                createdAt: `2026-11-1${index}T09:00:00.000Z`,
                rssLink: NEWS,
                postId,
            })),
        },
        async run(api) {
            const marked = await api.ok("POST /notifications/read-all")
            assert.deepEqual([marked.marked, marked.unreadCount], [2, 0])
            const again = await api.ok("POST /notifications/read-all")
            assert.deepEqual(
                [again.marked, again.unreadSequence],
                [0, marked.unreadSequence],
                "nothing changed, so the count keeps its number",
            )
            assert.equal((await unread(api)).total, 4)
        },
    },
    {
        name: "a refresh brings the Source's new Posts in unread and notifies; the next minutes it changes nothing",
        world: {
            ...library,
            subscriptions: [{ rssLink: NEWS, notify: true }, { rssLink: BLOG }],
            posts: [
                ...library.posts!,
                post("n8", NEWS, 21, { waiting: true, foundAt: undefined }),
                post("n9", NEWS, 22, { waiting: true, foundAt: undefined }),
            ],
        },
        async run(api) {
            const refresh = (rawRssLink: string) =>
                api.ok("POST /feed/refresh", { rawRssLink })
            assert.ok((await refresh(NEWS)).refresh.manualAt)
            assert.equal((await unread(api)).counts[NEWS], 4)
            assert.equal(
                (await api.ok("GET /notifications/unread-count")).unreadCount,
                2,
            )
            await refresh(NEWS)
            await refresh(BLOG)
            assert.equal(
                await api.refused("POST /feed/refresh", { rawRssLink: SHOW }),
                "400 not-subscribed",
            )
        },
    },
    {
        name: "more than three new Posts at once are one burst, and a refresh just made is not repeated",
        world: {
            sources: [
                { ...sources[0]! },
                { ...sources[1]!, manualAt: Date.now() - 60_000 },
            ],
            subscriptions: [
                { rssLink: NEWS, notify: true },
                { rssLink: BLOG, notify: true },
            ],
            posts: [
                ...[1, 2, 3, 4].map((day) =>
                    post(`n${day}`, NEWS, day, {
                        waiting: true,
                        foundAt: undefined,
                    }),
                ),
                post("b1", BLOG, 5, { waiting: true, foundAt: undefined }),
            ],
        },
        async run(api) {
            await api.ok("POST /feed/refresh", { rawRssLink: NEWS })
            const { notifications } = await api.ok("GET /notifications")
            assert.deepEqual(
                notifications.map((item: { type: string }) => item.type),
                ["new_posts_burst"],
            )
            await api.ok("POST /feed/refresh", { rawRssLink: BLOG })
            assert.equal((await unread(api)).counts[BLOG], 0)
        },
    },
    {
        name: "the end of a list names its Sources still loading older Posts",
        world: {
            ...library,
            sources: [
                { ...sources[0]!, olderPosts: "loading" },
                { ...sources[1]!, olderPosts: "complete" },
                { ...sources[2]!, olderPosts: "loading" },
            ],
            topics: [{ id: "tech", parentId: null, name: "Tech", position: 0 }],
            subscriptions: [
                { rssLink: NEWS, topicId: "tech" },
                { rssLink: BLOG, topicId: "tech" },
                { rssLink: SHOW },
            ],
        },
        async run(api) {
            const end = async (body: Record<string, unknown>) =>
                (await api.ok("POST /feed/posts/end", body)).loading
            assert.deepEqual(await end({ list: "topic", topicId: "tech" }), [
                NEWS,
            ])
            assert.deepEqual(
                await end({ list: "subscription", rssLink: SHOW }),
                [SHOW],
            )
            assert.deepEqual(
                await end({ list: "subscription", rssLink: BLOG }),
                [],
            )
            await api.ok("GET /feed")
        },
    },
    {
        name: "a Source's platform says when its Posts are short and its history partial",
        world: (() => {
            const links = [
                NEWS,
                "https://bsky.app/profile/did:plc:abc",
                "https://medium.com/feed/@ada",
            ]
            return {
                sources: links.map((rssLink) => ({ rssLink })),
                subscriptions: links.map((rssLink) => ({ rssLink })),
                posts: links.map((link, index) =>
                    post(`p${index}`, link, index + 1, { unread: true }),
                ),
            }
        })(),
        async run(api) {
            const { feeds } = await api.ok("GET /feed")
            assert.deepEqual(
                feeds.map((feed: { partialHistory?: string }) =>
                    String(feed.partialHistory),
                ),
                ["undefined", "undefined", "medium"],
            )
            for (const [id, short] of [
                ["p0", undefined],
                ["p1", true],
                ["p2", undefined],
            ] as const) {
                const opened = await api.ok("GET /feed/post", { postId: id })
                assert.equal(opened.post.short, short, id)
            }
            const { posts } = await api.ok("GET /feed/posts", { list: "new" })
            assert.deepEqual(
                posts.map((item: { short?: true }) => item.short),
                [undefined, true, undefined],
            )
        },
    },
    {
        name: "a Mute rule mutes unread Posts at once, and Undo brings them back",
        world: library,
        async run(api) {
            const created = await api.ok("POST /mute-rules", {
                phrase: "post  N1",
                field: "title",
                scope: { kind: "all" },
                duration: "forever",
            })
            assert.equal(created.count, 1)
            assert.equal((await unread(api)).total, 3)

            const subscription = { list: "subscription", rssLink: NEWS }
            const hidden = await list(api, subscription)
            assert.deepEqual(ids(hidden), ["n3", "n2"])
            assert.deepEqual([hidden.count, hidden.listCount], [2, 3])
            const shown = await list(api, { ...subscription, muted: "1" })
            assert.deepEqual(ids(shown), ["n3", "n2", "n1"])
            assert.equal(shown.posts[2].muted.phrase, "post N1")
            // What the reader saved stays where they saved it.
            const favorites = await list(api, { list: "favorite" })
            assert.deepEqual(ids(favorites), ["b1", "n1"])
            const opened = await api.ok("GET /feed/post", { postId: "n1" })
            assert.equal(opened.post.muted.reason, "rule")

            const { batchId } = created
            const undone = await api.ok("POST /feed/posts/unread", { batchId })
            assert.equal(undone.count, 1)
            assert.equal((await unread(api)).total, 4)
            const { rules } = await api.ok("GET /mute-rules")
            assert.equal(rules[0].mutedCount, 0)
        },
    },
    {
        name: "Mute rules cover their scope and field; deleting one leaves its Posts read",
        world: {
            ...library,
            topics: [
                { id: "reading", parentId: null, name: "Reading", position: 0 },
            ],
            subscriptions: [
                { rssLink: NEWS },
                { rssLink: BLOG, topicId: "reading" },
                { rssLink: SHOW },
            ],
        },
        async run(api) {
            const rule = { phrase: "all about", duration: "7d" }
            const create = (field: string, scope: object) =>
                api.ok("POST /mute-rules", { ...rule, field, scope })
            const topic = { kind: "topic", topicId: "reading" }
            assert.equal((await create("title", topic)).count, 0)
            assert.equal((await create("titleAndText", topic)).count, 1)
            const show = { kind: "subscription", rssLink: SHOW }
            const { ruleId, count } = await create("titleAndText", show)
            assert.equal(count, 1)
            assert.deepEqual((await unread(api)).counts, {
                [NEWS]: 2,
                [BLOG]: 0,
                [SHOW]: 0,
            })
            const { rules } = await api.ok("GET /mute-rules")
            assert.deepEqual(
                rules.map((rule: { scopeName: string; mutedCount: number }) => [
                    rule.scopeName,
                    rule.mutedCount,
                ]),
                [
                    ["Show", 1],
                    ["Reading", 1],
                    ["Reading", 0],
                ],
            )

            const deleted = await api.ok(`DELETE /mute-rules/${ruleId}`)
            assert.equal(deleted.unmuted, 1)
            const { posts } = await list(api, {
                list: "subscription",
                rssLink: SHOW,
            })
            assert.deepEqual(
                posts.map((row: { postId: string; read: boolean }) => [
                    row.postId,
                    row.read,
                ]),
                [
                    ["s1", true],
                    ["s2", true],
                ],
            )
        },
    },
    {
        name: "an edited Mute rule and its refusals",
        world: library,
        async run(api) {
            const rule = {
                phrase: "Post n1",
                field: "title",
                scope: { kind: "subscription", rssLink: NEWS },
            }
            const { ruleId } = await api.ok("POST /mute-rules", {
                ...rule,
                duration: "forever",
            })
            const path = `PUT /mute-rules/${ruleId}`
            await api.ok(path, { ...rule, phrase: "Post n2" })
            // Only future Posts follow the change.
            assert.equal((await unread(api)).counts[NEWS], 1)
            const [edited] = (await api.ok("GET /mute-rules")).rules
            assert.deepEqual([edited.phrase, edited.mutedCount], ["Post n2", 1])

            for (const [change, answer] of [
                [{ phrase: "  " }, "400 invalid-mute-rule"],
                [{ phrase: "x".repeat(101) }, "400 invalid-mute-rule"],
                [
                    { scope: { kind: "topic", topicId: "none" } },
                    "404 topic-not-found",
                ],
                [
                    {
                        scope: {
                            kind: "subscription",
                            rssLink: "https://other.example/feed",
                        },
                    },
                    "400 not-subscribed",
                ],
            ] as const) {
                const input = { ...rule, ...change }
                assert.equal(await api.refused(path, input), answer)
                assert.equal(
                    await api.refused("POST /mute-rules", {
                        ...input,
                        duration: "7d",
                    }),
                    answer,
                )
            }
            assert.equal(
                await api.refused("DELETE /mute-rules/none"),
                "404 mute-rule-not-found",
            )
        },
    },
    {
        name: "a muted Post comes back read when unmuted, and unread when marked unread",
        world: library,
        async run(api) {
            await api.ok("POST /mute-rules", {
                phrase: "post",
                field: "title",
                scope: { kind: "subscription", rssLink: NEWS },
                duration: "forever",
            })
            await api.ok("POST /mute-rules/unmute", { postId: "n1" })
            await api.ok("POST /feed/items/read", { postId: "n2", read: false })
            const { posts } = await list(api, {
                list: "subscription",
                rssLink: NEWS,
            })
            assert.deepEqual(
                posts.map((row: { postId: string; read: boolean }) => [
                    row.postId,
                    row.read,
                ]),
                [
                    ["n3", true],
                    ["n2", false],
                    ["n1", true],
                ],
            )
            assert.equal(
                await api.refused("POST /mute-rules/unmute", {
                    postId: "none",
                }),
                "404 post-not-found",
            )
        },
    },
    {
        name: "a matching new Post arrives muted: no unread, no Notification",
        world: {
            sources,
            subscriptions: [{ rssLink: NEWS, notify: true }],
            posts: [
                post("w1", NEWS, 20, { waiting: true, title: "A giveaway" }),
                post("w2", NEWS, 21, { waiting: true, title: "A story" }),
            ],
        },
        async run(api) {
            await api.ok("POST /mute-rules", {
                phrase: "Giveaway",
                field: "title",
                scope: { kind: "all" },
                duration: "forever",
            })
            await api.ok("POST /feed/refresh", { rawRssLink: NEWS })
            assert.deepEqual(ids(await list(api, { list: "new" })), ["w2"])
            const { notifications } = await api.ok("GET /notifications")
            assert.equal(notifications.length, 1)
            const { posts } = await list(api, {
                list: "subscription",
                rssLink: NEWS,
                muted: "1",
            })
            assert.deepEqual(
                posts.map((row: { muted?: { phrase: string } }) =>
                    String(row.muted?.phrase),
                ),
                ["undefined", "Giveaway"],
            )
        },
    },
    {
        name: "Hide Shorts mutes a YouTube Subscription's Shorts until it is off",
        world: {
            sources: [
                ...sources,
                { rssLink: VIDEOS, title: "V", kind: "video" },
            ],
            subscriptions: [{ rssLink: VIDEOS }, { rssLink: NEWS }],
            posts: [
                post("v1", VIDEOS, 10, {
                    unread: true,
                    link: "https://www.youtube.com/shorts/aaaaaaaaaaa",
                }),
                post("v2", VIDEOS, 11, {
                    unread: true,
                    link: "https://www.youtube.com/watch?v=bbbbbbbbbbb",
                }),
            ],
        },
        async run(api) {
            const hide = (hide: boolean, rssLink = VIDEOS) =>
                ["POST /mute-rules/hide-shorts", { rssLink, hide }] as const
            const { muted } = await api.ok(...hide(true))
            assert.equal(muted.count, 1)
            const { feeds } = await api.ok("GET /feed")
            assert.deepEqual(
                feeds.map((feed: { hideShorts?: boolean }) =>
                    String(feed.hideShorts),
                ),
                ["true", "undefined"],
            )
            const { posts } = await list(api, {
                list: "subscription",
                rssLink: VIDEOS,
                muted: "1",
            })
            assert.deepEqual(posts[1].muted, { reason: "short" })
            await api.ok(...hide(false))
            assert.deepEqual((await unread(api)).counts, {
                [VIDEOS]: 1,
                [NEWS]: 0,
            })
            assert.equal(
                await api.refused(...hide(true, NEWS)),
                "400 shorts-not-supported",
            )
        },
    },
    {
        name: "another account's data is refused",
        world: library,
        async run(api) {
            assert.equal(
                await api.refused("GET /feed", { userId: "somebody" }),
                "403 forbidden",
            )
            assert.equal(
                await api.refused("POST /feed/items/read", {
                    userId: "somebody",
                    postId: "n1",
                }),
                "403 forbidden",
            )
        },
    },
]

import assert from "node:assert/strict"
import type { Client } from "./client.js"
import type { Scenario } from "./scenarios.js"
import type { World, WorldPost } from "./world.js"

/*
 * Global search, on Elasticsearch and on the stand-in's few lines. Posts here
 * use words as they are written and one short sentence of text: word forms and
 * how a long text is cut are the index's own business
 * (`api/search.postgres.test.ts`).
 */

const NEWS = "https://news.example/feed"
const VIDEO = "https://video.example/feed"
const LEFT = "https://left.example/feed"

function post(
    postId: string,
    rssLink: string,
    day: number,
    title: string,
    text: string,
    state: Partial<WorldPost> = {},
): WorldPost {
    return {
        postId,
        rssLink,
        title,
        publishedAt: `2026-11-${String(day).padStart(2, "0")}T08:00:00.000Z`,
        content: `<p>${text}</p>`,
        contentSnippet: text,
        ...state,
    }
}

const library: World = {
    sources: [
        { rssLink: NEWS, title: "News", kind: "posts" },
        { rssLink: VIDEO, title: "Video", kind: "video" },
        { rssLink: LEFT, title: "Left", kind: "posts" },
    ],
    subscriptions: [{ rssLink: NEWS }, { rssLink: VIDEO }],
    posts: [
        post("bridge", NEWS, 10, "What keeps a bridge up", "Steel and stone", {
            unread: true,
        }),
        post("stone", NEWS, 11, "Old roads", "A stone bridge in the hills"),
        post("garden", VIDEO, 12, "Garden walls", "Stone by stone", {
            laterAt: "2026-11-13T08:00:00.000Z",
        }),
        post("left", LEFT, 13, "A stone nobody follows", "Nothing else"),
        post("kept", LEFT, 14, "A stone worth keeping", "Nothing else", {
            favoriteAt: "2026-11-15T08:00:00.000Z",
        }),
    ],
}

async function search(
    api: Client,
    q: string,
    options: Record<string, unknown> = {},
) {
    return api.ok("POST /search/posts", { q, order: "newest", ...options })
}
const ids = (page: { results: { post: { postId: string } }[] }) =>
    page.results.map(({ post }) => post.postId)

export const searchScenarios: Scenario[] = [
    {
        name: "search: every word must match, in the title or the text, in the Posts the reader may see",
        world: library,
        async run(api) {
            const stone = await search(api, "stone")
            assert.deepEqual(ids(stone), ["kept", "garden", "stone", "bridge"])
            assert.equal(stone.count, 4)
            assert.deepEqual(ids(await search(api, "bridge stone")), [
                "stone",
                "bridge",
            ])
            assert.deepEqual(ids(await search(api, "nowhere")), [])
            assert.deepEqual(ids(await search(api, "  ")), [])
            assert.deepEqual(ids(await search(api, "-stone")), [])
        },
    },
    {
        name: "search: the last word matches as a beginning, a phrase as written, and - excludes",
        world: library,
        async run(api) {
            assert.deepEqual(ids(await search(api, "bri")), ["stone", "bridge"])
            assert.deepEqual(ids(await search(api, "bri stone")), [])
            assert.deepEqual(ids(await search(api, '"stone bridge"')), [
                "stone",
            ])
            assert.deepEqual(ids(await search(api, "stone -bridge")), [
                "kept",
                "garden",
            ])
        },
    },
    {
        name: "search: a typo finds similar words, only when nothing matches",
        world: library,
        async run(api) {
            const similar = await search(api, "brigde")
            assert.equal(similar.approximate, true)
            assert.deepEqual(ids(similar), ["stone", "bridge"])
            assert.equal((await search(api, "bridge")).approximate, false)
        },
    },
    {
        name: "search: Kind and Source narrow it, and the best match has the word in its title",
        world: library,
        async run(api) {
            const kind = await search(api, "stone", { kind: "video" })
            assert.deepEqual(ids(kind), ["garden"])
            const source = await search(api, "stone", { source: NEWS })
            assert.deepEqual(ids(source), ["stone", "bridge"])
            const best = await search(api, "bridge", { order: "best" })
            assert.deepEqual(ids(best), ["bridge", "stone"])
        },
    },
    {
        name: "search: pages follow each other in either order, and a cursor keeps to its search",
        world: library,
        async run(api) {
            for (const [order, expected] of [
                ["newest", ["kept", "garden", "stone", "bridge"]],
                ["oldest", ["bridge", "stone", "garden", "kept"]],
            ] as const) {
                const first = await search(api, "stone", { order, limit: 3 })
                const second = await search(api, "stone", {
                    order,
                    limit: 3,
                    cursor: first.nextCursor,
                })
                assert.deepEqual([...ids(first), ...ids(second)], expected)
                assert.equal(second.nextCursor, null)
            }
            const { nextCursor } = await search(api, "stone", { limit: 1 })
            assert.equal(
                await api.refused("POST /search/posts", {
                    q: "stone",
                    order: "oldest",
                    cursor: nextCursor,
                }),
                "400 invalid-cursor",
            )
        },
    },
    {
        name: "search: with text off only titles match, and results show the reader's own state",
        world: library,
        async run(api) {
            await api.ok("POST /feed/items/read", {
                postId: "bridge",
                read: true,
            })
            const found = await search(api, "bridge")
            assert.equal(found.results[1].post.read, true)
            await api.ok("PUT /settings/search", { text: false })
            assert.deepEqual(ids(await search(api, "bridge")), ["bridge"])
        },
    },
    {
        name: "search: following and leaving a Source counts in the next search",
        world: library,
        async run(api) {
            await api.ok("DELETE /feed", { rawRssLink: NEWS })
            assert.deepEqual(ids(await search(api, "stone")), [
                "kept",
                "garden",
            ])
        },
    },
]

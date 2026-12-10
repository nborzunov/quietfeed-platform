import assert from "node:assert/strict"
import { test } from "node:test"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { resolveSourceLink } from "../sources/resolveSourceLink.js"
import { memoryRepositories } from "../../test/support/memoryRepositories.js"
import { previewFeed } from "./previewFeed.js"

const rssLink = "https://example.com/feed"
const now = new Date("2026-11-08T12:00:00Z")

test("a stored feed is previewed newest first", async () => {
    const post = (id: string, publishedAt: string, title: string) =>
        new Post({
            id,
            rssLink,
            title,
            link: `https://example.com/${id}`,
            publishedAt: new Date(publishedAt),
            content: "",
            contentSnippet: "",
            summary: "",
        })
    const preview = await previewFeed(
        { userId: "user", rawRssLink: rssLink, now },
        {
            ...memoryRepositories({
                sources: [
                    new Source({ rssLink, title: "Example", lastFetchAt: now }),
                ],
                posts: [
                    post("aaa", "2026-01-01T00:00:00Z", "january"),
                    post("zzz", "2026-11-08T12:00:00Z", "november"),
                ],
            }),
            sourceLinks: { resolve: resolveSourceLink },
            feeds: {
                fetch: async () => ({
                    title: "Example",
                    fetchedAt: now,
                    items: [],
                }),
            },
        },
    )

    assert.deepEqual(
        preview.posts.map((item) => item.title),
        ["november", "january"],
    )
})

test("a preview of a feed longer than the cap stores only its newest Posts", async () => {
    const store = memoryRepositories({})
    const items = [3, 2, 1].map((hours) => ({
        id: `p${hours}`,
        title: `p${hours}`,
        link: `https://example.com/p${hours}`,
        pubDate: new Date(now.getTime() - hours * 3_600_000).toISOString(),
        content: "",
        contentSnippet: "",
        summary: "",
    }))

    await previewFeed(
        { userId: "user", rawRssLink: rssLink, now },
        {
            ...store,
            sourceLinks: { resolve: resolveSourceLink },
            feeds: {
                fetch: async () => ({
                    title: "Example",
                    fetchedAt: now,
                    items,
                }),
            },
            olderPostsCap: 2,
        },
    )

    assert.deepEqual(
        (await store.posts.listByLink(rssLink)).map((post) => post.id).sort(),
        ["p1", "p2"],
    )
})

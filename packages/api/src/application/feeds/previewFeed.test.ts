import assert from "node:assert/strict"
import { test } from "node:test"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { resolveSourceLink } from "../sources/resolveSourceLink.js"
import { testStorage } from "../../test/support/testStorage.js"
import { previewFeed } from "./previewFeed.js"
import { featuresOff } from "../../test/support/featuresOff.js"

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
            ...featuresOff,
            ...(await testStorage({
                sources: [
                    new Source({ rssLink, title: "Example", lastFetchAt: now }),
                ],
                posts: [
                    post("aaa", "2026-01-01T00:00:00Z", "january"),
                    post("zzz", "2026-11-08T12:00:00Z", "november"),
                ],
            })),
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

    assert.ok("posts" in preview)
    assert.deepEqual(
        preview.posts.map((item) => item.title),
        ["november", "january"],
    )
})

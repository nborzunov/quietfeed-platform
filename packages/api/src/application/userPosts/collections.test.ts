import { test } from "node:test"
import assert from "node:assert/strict"
import { memoryRepositories } from "../../test/support/memoryRepositories.js"
import { testUser } from "../../test/support/testUser.js"
import { UserPost, MissingUserPost } from "../../domain/userPosts/userPost.js"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { toggleCollection } from "./toggleCollection.js"
import { listPosts, openPost } from "../posts/postLists.js"

const collection = (
    deps: Parameters<typeof listPosts>[1],
    userId: string,
    list: "favorite" | "later",
) =>
    listPosts({ userId, scope: { list }, page: { limit: 50 } }, deps).then(
        (page) => page.items,
    )

test("collections retain readable posts after unsubscribe and isolate personal marks", async () => {
    const deps = memoryRepositories({
        users: [testUser("owner"), testUser("other")],
        sources: [
            new Source({
                rssLink: "https://example.com/feed",
                lastFetchAt: new Date(0),
            }),
        ],
        posts: [
            new Post({
                id: "p",
                rssLink: "https://example.com/feed",
                title: "Saved post",
                link: "https://example.com/p",
                content: "Still readable",
                contentSnippet: "",
                summary: "",
            }),
        ],
        userPosts: [
            new UserPost({
                userId: "owner",
                postId: "p",
                rssLink: "https://example.com/feed",
                readState: "unread",
            }),
        ],
    })
    await toggleCollection(
        { userId: "owner", postId: "p", collection: "later" },
        deps,
    )
    await toggleCollection(
        { userId: "owner", postId: "p", collection: "favorite" },
        deps,
    )
    const items = await collection(deps, "owner", "later")
    assert.equal(
        (await openPost({ userId: "owner", postId: "p" }, deps)).content,
        "Still readable",
    )
    assert.equal(items[0]?.subscribed, false)
    assert.equal(items[0]?.read, false)
    assert.ok(items[0]?.favoriteAt)
    assert.deepEqual(await collection(deps, "other", "later"), [])
    await assert.rejects(
        toggleCollection(
            { userId: "other", postId: "p", collection: "favorite" },
            deps,
        ),
        MissingUserPost,
    )
    await toggleCollection(
        { userId: "owner", postId: "p", collection: "later" },
        deps,
    )
    assert.deepEqual(await collection(deps, "owner", "later"), [])
    assert.equal((await collection(deps, "owner", "favorite")).length, 1)
})

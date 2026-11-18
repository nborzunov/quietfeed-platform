import { test } from "node:test"
import assert from "node:assert/strict"
import { memoryRepositories } from "../../test/support/memoryRepositories.js"
import { UserPost, MissingUserPost } from "../../domain/userPosts/userPost.js"
import { Post } from "../../domain/posts/post.js"
import { toggleCollection } from "./toggleCollection.js"
import { getCollection } from "../feeds/getCollection.js"

test("collections retain readable posts after unsubscribe and isolate personal marks", async () => {
    const deps = memoryRepositories({
        posts: [
            new Post({
                id: "p",
                rssLink: "https://example.com/feed",
                title: "Saved post",
                link: "https://example.com/p",
                pubDate: "",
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
    const items = await getCollection(
        { userId: "owner", collection: "later" },
        deps,
    )
    assert.equal(items[0]?.content, "Still readable")
    assert.equal(items[0]?.subscribed, false)
    assert.equal(items[0]?.read, false)
    assert.ok(items[0]?.favoriteAt)
    assert.deepEqual(
        await getCollection({ userId: "other", collection: "later" }, deps),
        [],
    )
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
    assert.deepEqual(
        await getCollection({ userId: "owner", collection: "later" }, deps),
        [],
    )
    assert.equal(
        (await getCollection({ userId: "owner", collection: "favorite" }, deps))
            .length,
        1,
    )
})

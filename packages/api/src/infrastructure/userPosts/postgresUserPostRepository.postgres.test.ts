import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { postgresTestDatabase } from "../../test/support/postgresTestDatabase.js"
import { testUser } from "../../test/support/testUser.js"
import { DatabaseHandle } from "../db/databaseHandle.js"
import { PostgresPostRepository } from "../posts/postgresPostRepository.js"
import { PostgresSourceRepository } from "../sources/postgresSourceRepository.js"
import { PostgresSubscriptionRepository } from "../subscriptions/postgresSubscriptionRepository.js"
import { PostgresUserRepository } from "../users/postgresUserRepository.js"
import { PostgresUserPostRepository } from "./postgresUserPostRepository.js"

/*
 * Concurrent writes, which the in-memory adapter does not model. What both
 * adapters do is in src/test/storage.
 */

const { skip, connect } = postgresTestDatabase()

test(
    "PostgreSQL: saving playback with nothing stored waits for, and is not undone by, a concurrent write",
    { skip },
    async () => {
        const { db, handle } = await connect()
        const run = randomUUID()
        const ada = `ada-${run}`
        const rssLink = `https://example.com/${run}/videos.xml`
        const postId = `${run}-video`
        await new PostgresUserRepository(handle).save(testUser(ada))
        await new PostgresSourceRepository(handle).save(
            new Source({ rssLink, kind: "video", lastFetchAt: new Date() }),
        )
        await new PostgresPostRepository(handle).saveAll([
            new Post({
                id: postId,
                rssLink,
                title: "Video",
                link: "https://example.com/video",
                content: "c",
                contentSnippet: "s",
                summary: "s",
            }),
        ])
        await new PostgresSubscriptionRepository(handle).create(
            new Subscription({ userId: ada, rssLink }),
        )
        const userPosts = new PostgresUserPostRepository(handle)
        // Its own handle: outside this request's transaction, on another connection.
        const other = new PostgresUserPostRepository(
            new DatabaseHandle(db, db.$client),
        )
        let concurrent: Promise<unknown> | undefined
        const saved = await userPosts.savePlayback(ada, postId, (current) => {
            // Another request marks it unread while this one holds the row.
            concurrent = other.toggle(ada, postId, "read")
            return current.recordPlayback(
                { position: 30, duration: 600 },
                new Date(),
                "video",
            )
        })
        assert.equal(saved?.readState, "read")
        await concurrent
        const final = await userPosts.find(ada, postId)
        assert.equal(final?.readState, "unread")
        assert.equal(final?.playback?.position, 30)
    },
)

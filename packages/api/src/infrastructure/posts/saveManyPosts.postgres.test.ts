import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { Post } from "../../domain/posts/post.js"
import { postgresTestDatabase } from "../../test/support/postgresTestDatabase.js"
import * as schema from "../db/schema.js"
import { PostgresPostRepository } from "./postgresPostRepository.js"

const { skip, connect } = postgresTestDatabase()

test(
    "a poll with more Posts than one statement can hold is stored whole",
    { skip },
    async () => {
        const { db, handle } = await connect()
        const rssLink = `https://a.example/${randomUUID()}`
        await db
            .insert(schema.sources)
            .values({ rssLink, lastFetchAt: new Date() })
        const posts = new PostgresPostRepository(handle)
        const many = Array.from(
            { length: 7_500 },
            (_, index) =>
                new Post({
                    id: `${rssLink}/${index}`,
                    rssLink,
                    title: `${index}`,
                    link: rssLink,
                    content: "",
                    contentSnippet: "",
                    summary: "",
                }),
        )
        assert.equal((await posts.saveAll(many)).length, many.length)
        // Stored before: none of them is new.
        assert.equal((await posts.saveAll(many)).length, 0)
    },
)

import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { eq, sql } from "drizzle-orm"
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

test("a poll writes only new and changed Posts", { skip }, async () => {
    const { db, handle } = await connect()
    const rssLink = `https://a.example/${randomUUID()}`
    await db
        .insert(schema.sources)
        .values({ rssLink, lastFetchAt: new Date() })
    const posts = new PostgresPostRepository(handle)
    const post = (name: string, fields: Partial<Post> = {}) =>
        new Post({
            id: `${rssLink}/${name}`,
            rssLink,
            title: name,
            link: rssLink,
            content: "",
            contentSnippet: "",
            summary: "",
            publishedAt: new Date("2026-12-01T10:00:00Z"),
            ...fields,
        })
    /** The transaction that last wrote each Post. */
    const writes = async () =>
        new Map(
            (
                await db
                    .select({
                        title: schema.posts.title,
                        by: sql<string>`xmin::text`,
                    })
                    .from(schema.posts)
                    .where(eq(schema.posts.rssLink, rssLink))
            ).map((row) => [row.title, row.by]),
        )
    await posts.saveAll([
        post("same", { imageUrl: "https://a.example/1.jpg" }),
        post("edited"),
    ])
    const before = await writes()
    // Without its picture, which an earlier poll had: it keeps that one.
    await posts.saveAll([post("same"), post("edited", { content: "more" })])
    const after = await writes()
    assert.equal(after.get("same"), before.get("same"))
    assert.notEqual(after.get("edited"), before.get("edited"))
})

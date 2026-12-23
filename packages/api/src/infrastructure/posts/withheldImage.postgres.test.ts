import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { Post } from "../../domain/posts/post.js"
import { postgresTestDatabase } from "../../test/support/postgresTestDatabase.js"
import * as schema from "../db/schema.js"
import { PostgresPostRepository } from "./postgresPostRepository.js"

const { skip, connect } = postgresTestDatabase()

test(
    "a withheld picture is cleared; one a feed merely left out is kept",
    { skip },
    async () => {
        const { db, handle } = await connect()
        const run = randomUUID()
        const [rssLink, other] = [
            `https://a.example/${run}`,
            `https://b.example/${run}`,
        ]
        await db
            .insert(schema.sources)
            .values(
                [rssLink, other].map((link) => ({
                    rssLink: link,
                    lastFetchAt: new Date(),
                })),
            )
        const posts = new PostgresPostRepository(handle)
        const post = (id: string, image: object, link = rssLink) =>
            new Post({
                id: `${run}-${id}`,
                rssLink: link,
                title: id,
                link: "https://a.example/",
                content: "",
                contentSnippet: "",
                summary: "",
                ...image,
            })
        const imageUrl = "https://a.example/a.jpg"
        await posts.saveAll([
            post("labelled", { imageUrl }),
            post("left-out", { imageUrl }),
            post("elsewhere", { imageUrl }, other),
        ])
        await posts.saveAll([
            post("labelled", { imageWithheld: true }),
            post("left-out", {}),
            post("elsewhere", { imageWithheld: true }),
            post("new", { imageWithheld: true }),
        ])
        const stored = await posts.listByIds(
            ["labelled", "left-out", "elsewhere", "new"].map(
                (id) => `${run}-${id}`,
            ),
        )
        assert.deepEqual(
            Object.fromEntries(
                stored.map((item) => [item.title, item.imageUrl]),
            ),
            {
                labelled: undefined,
                "left-out": imageUrl,
                // Another Source's Post is not this one's to change.
                elsewhere: imageUrl,
                new: undefined,
            },
        )
    },
)

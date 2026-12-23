import assert from "node:assert/strict"
import {
    hoursAfter,
    PAST,
    post,
    source,
    storageScenario,
} from "./storageScenario.js"

storageScenario(
    "a Source's publications: every Post counts, the newest dated one is the latest",
    async ({ open, id, link }) => {
        const [dated, undated] = [link("dated"), link("undated")]
        const { posts } = await open({
            sources: [source(dated), source(undated)],
            posts: [
                post(id("old"), dated, { publishedAt: PAST }),
                post(id("new"), dated, { publishedAt: hoursAfter(PAST, 5) }),
                post(id("unknown"), dated),
                post(id("only"), undated),
            ],
        })
        assert.deepEqual(
            await posts.publicationsByLinks([dated, undated, link("none")]),
            new Map([
                [dated, { count: 3, latestAt: hoursAfter(PAST, 5) }],
                [undated, { count: 1 }],
            ]),
        )
    },
)

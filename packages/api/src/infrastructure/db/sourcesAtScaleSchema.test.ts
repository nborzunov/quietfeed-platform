import assert from "node:assert/strict"
import { test } from "node:test"
import { siteOf } from "../../domain/sources/site.js"
import { withDatabaseBefore } from "../../test/support/scratchDatabase.js"

const skip = !process.env.TEST_DATABASE_URL && "TEST_DATABASE_URL is not set"

test(
    "migration 0021 gives every stored Source its site and due time (#134)",
    { skip },
    async () => {
        await withDatabaseBefore(
            "0021_sources_at_scale",
            async (pool, migrateRest) => {
                const links = [
                    "https://www.youtube.com/feeds/videos.xml?channel_id=UC1",
                    "https://c418.bandcamp.com/music",
                    "https://medium.com/feed/@ev",
                    "https://writer.substack.com/feed",
                    "https://notsubstack.com/feed",
                    "https://www.example.com:8443/feed",
                    "https://bsky.app/profile/did:plc:abc",
                    "http://blog.example.co.uk",
                ]
                const due = Date.parse("2026-12-28T10:00:00Z")
                const states = [
                    // PostgreSQL cannot read a NUL in JSON.
                    JSON.stringify({ error: 'a \0 "dueAt":5', dueAt: due }),
                    JSON.stringify({ dueAt: due, automaticFailures: 14 }),
                    null,
                ]
                for (const [index, link] of links.entries())
                    await pool.query(
                        `insert into sources (rss_link, last_fetch_at, refresh_state) values ($1, now(), $2)`,
                        [link, states[index % 3]],
                    )

                await migrateRest()

                const { rows } = await pool.query<{
                    rss_link: string
                    site: string
                    due_at: Date | null
                }>(`select rss_link, site, due_at from sources`)
                assert.deepEqual(
                    new Map(
                        rows.map((row) => [
                            row.rss_link,
                            [row.site, row.due_at?.getTime()],
                        ]),
                    ),
                    new Map(
                        links.map((link, index) => [
                            link,
                            [siteOf(link), [due, undefined, 0][index % 3]],
                        ]),
                    ),
                )
            },
        )
    },
)

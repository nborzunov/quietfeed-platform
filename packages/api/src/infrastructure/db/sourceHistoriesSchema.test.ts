import assert from "node:assert/strict"
import { test } from "node:test"
import { withDatabaseBefore } from "../../test/support/scratchDatabase.js"

const skip = !process.env.TEST_DATABASE_URL && "TEST_DATABASE_URL is not set"

test(
    "migration 0014 turns every capped load into a complete one and no longer accepts capped (#77)",
    { skip },
    async () => {
        await withDatabaseBefore(
            "0014_source_histories_no_cap",
            async (pool, migrateRest) => {
                const states = ["loading", "complete", "capped", "failed"]
                for (const state of states) {
                    const rssLink = `https://example.com/${state}.xml`
                    await pool.query(
                        `insert into sources (rss_link, last_fetch_at) values ($1, now())`,
                        [rssLink],
                    )
                    await pool.query(
                        `insert into source_histories (rss_link, state, cursor, pages, loaded, started_at, updated_at)
                         values ($1, $2, $3, 20, 1000, now(), now())`,
                        [rssLink, state, state === "loading" ? "c20" : null],
                    )
                }

                await migrateRest()

                const rows = await pool.query<{
                    rss_link: string
                    state: string
                    loaded: number
                }>(
                    `select rss_link, state, loaded from source_histories order by rss_link`,
                )
                assert.deepEqual(
                    rows.rows.map((row) => [
                        row.rss_link,
                        row.state,
                        row.loaded,
                    ]),
                    [
                        ["https://example.com/capped.xml", "complete", 1000],
                        ["https://example.com/complete.xml", "complete", 1000],
                        ["https://example.com/failed.xml", "failed", 1000],
                        ["https://example.com/loading.xml", "loading", 1000],
                    ],
                )
                await assert.rejects(
                    pool.query(
                        `update source_histories set state = 'capped' where rss_link = $1`,
                        ["https://example.com/complete.xml"],
                    ),
                    /source_histories_state_check/,
                )
            },
        )
    },
)

test(
    "migration 0020 gives a load that already failed its full number of tries (#99)",
    { skip },
    async () => {
        await withDatabaseBefore(
            "0020_unreachable_sources",
            async (pool, migrateRest) => {
                const rssLink = "https://example.com/failed.xml"
                await pool.query(
                    `insert into sources (rss_link, last_fetch_at) values ($1, now())`,
                    [rssLink],
                )
                await pool.query(
                    `insert into source_histories (rss_link, state, cursor, pages, loaded, started_at, updated_at)
                     values ($1, 'failed', 'c2', 2, 100, now(), now())`,
                    [rssLink],
                )

                await migrateRest()

                const { rows } = await pool.query(
                    `select state, cursor, failures from source_histories`,
                )
                assert.deepEqual(rows, [
                    { state: "failed", cursor: "c2", failures: 0 },
                ])
                await pool.query(
                    `update source_histories set state = 'unreachable', failures = 4`,
                )
            },
        )
    },
)

test(
    "migration 0020 also runs where the feature branch's own 0017 already did (#106)",
    { skip },
    async () => {
        await withDatabaseBefore(
            "0020_unreachable_sources",
            async (pool, migrateRest) => {
                await pool.query(
                    `alter table source_histories add column failures integer default 0 not null`,
                )
                await migrateRest()
                const { rows } = await pool.query(
                    `select failures from source_histories`,
                )
                assert.deepEqual(rows, [])
            },
        )
    },
)

test(
    "migration 0022 lets a load in progress carry on, with no checkpoint yet (#82)",
    { skip },
    async () => {
        await withDatabaseBefore(
            "0022_older_posts_checkpoint",
            async (pool, migrateRest) => {
                await pool.query(
                    `insert into sources (rss_link, last_fetch_at) values ('https://example.com/feed', now())`,
                )
                await pool.query(
                    `insert into source_histories (rss_link, state, cursor, pages, loaded, started_at, updated_at)
                     values ('https://example.com/feed', 'loading', 'c37', 37, 1850, now(), now())`,
                )

                await migrateRest()

                const { rows } = await pool.query(
                    `select state, cursor, pages, checkpoint, checkpoint_pages from source_histories`,
                )
                assert.deepEqual(rows, [
                    {
                        state: "loading",
                        cursor: "c37",
                        pages: 37,
                        checkpoint: null,
                        checkpoint_pages: null,
                    },
                ])
            },
        )
    },
)

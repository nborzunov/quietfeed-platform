import assert from "node:assert/strict"
import { test } from "node:test"
import { withDatabaseBefore } from "../../test/support/scratchDatabase.js"

const skip = !process.env.TEST_DATABASE_URL && "TEST_DATABASE_URL is not set"

test(
    "migration 0025 keeps stored rows unmuted, and lets no muted row be unread or without its reason (#74)",
    { skip },
    async () => {
        await withDatabaseBefore(
            "0025_reader_control",
            async (pool, migrateRest) => {
                const link = "https://blog.example/feed"
                await pool.query(
                    "insert into users (id, email, created_at) values ('ada', 'ada@example.com', now())",
                )
                await pool.query(
                    "insert into sources (rss_link, last_fetch_at) values ($1, now())",
                    [link],
                )
                await pool.query(
                    "insert into subscriptions (user_id, rss_link, subscribed_at) values ('ada', $1, now())",
                    [link],
                )
                await pool.query(
                    `insert into posts (id, rss_link, title, link, content, content_snippet, summary)
                     values ('p', $1, 'P', 'https://blog.example/p', '', '', '')`,
                    [link],
                )
                await pool.query(
                    "insert into user_posts (user_id, post_id, rss_link, read_state) values ('ada', 'p', $1, 'unread')",
                    [link],
                )
                await migrateRest()

                const { rows } = await pool.query(
                    `select read_state, muted_at, mute_reason, mute_rule_id, is_short, hide_shorts
                     from user_posts join posts on posts.id = post_id
                     join subscriptions using (user_id)`,
                )
                assert.deepEqual(rows, [
                    {
                        read_state: "unread",
                        muted_at: null,
                        mute_reason: null,
                        mute_rule_id: null,
                        is_short: null,
                        hide_shorts: false,
                    },
                ])
                const set = (columns: string) =>
                    pool.query(`update user_posts set ${columns}`)
                const refused = { code: "23514" }
                await assert.rejects(
                    set("muted_at = now(), mute_reason = 'short'"),
                    refused,
                )
                await assert.rejects(
                    set("read_state = 'read', muted_at = now()"),
                    refused,
                )
                await assert.rejects(
                    set(
                        "read_state = 'read', muted_at = now(), mute_reason = 'rule'",
                    ),
                    refused,
                )
                await set(
                    "read_state = 'read', muted_at = now(), mute_reason = 'short'",
                )
            },
        )
    },
)

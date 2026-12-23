import assert from "node:assert/strict"
import { test } from "node:test"
import { withDatabaseBefore } from "../../test/support/scratchDatabase.js"

const skip = !process.env.TEST_DATABASE_URL && "TEST_DATABASE_URL is not set"

test(
    "migration 0015 stops listing originals and queues their objects for deletion (#80)",
    { skip },
    async () => {
        await withDatabaseBefore(
            "0015_image_sizes",
            async (pool, migrateRest) => {
                const insert = (
                    name: string,
                    status: string,
                    variants: object,
                ) =>
                    pool.query(
                        `insert into image_assets (origin_url_hash, origin_url, content_hash, variants, status)
                     values ($1, $2, $3, $4, $5)`,
                        [
                            name,
                            `https://e.com/${name}.png`,
                            status === "ready" ? name : null,
                            JSON.stringify(variants),
                            status,
                        ],
                    )
                await insert("legacy", "ready", {
                    original: "images/le/legacy/original.jpg",
                    "160": "images/le/legacy/160.webp",
                    "480": "images/le/legacy/480.webp",
                    "1200": "images/le/legacy/1200.webp",
                })
                await insert("pending", "pending", {})
                await insert("failed", "failed", {})

                await migrateRest()

                const assets = await pool.query<{
                    origin_url_hash: string
                    variants: Record<string, string>
                }>(
                    `select origin_url_hash, variants from image_assets order by origin_url_hash`,
                )
                assert.deepEqual(
                    assets.rows.map((row) => [
                        row.origin_url_hash,
                        row.variants,
                    ]),
                    [
                        ["failed", {}],
                        [
                            "legacy",
                            {
                                "160": "images/le/legacy/160.webp",
                                "480": "images/le/legacy/480.webp",
                                "1200": "images/le/legacy/1200.webp",
                            },
                        ],
                        ["pending", {}],
                    ],
                )
                const deletions = await pool.query<{ key: string }>(
                    `select key from image_object_deletions`,
                )
                assert.deepEqual(
                    deletions.rows.map((row) => row.key),
                    ["images/le/legacy/original.jpg"],
                )
            },
        )
    },
)

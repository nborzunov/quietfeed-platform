import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { sql } from "drizzle-orm"
import { drizzle } from "drizzle-orm/node-postgres"
import { ImageAsset } from "../../domain/images/imageAsset.js"
import { DatabaseHandle } from "../db/databaseHandle.js"
import * as schema from "../db/schema.js"
import { withScratchDatabase } from "../../test/support/scratchDatabase.js"
import { postgresTestDatabase } from "../../test/support/postgresTestDatabase.js"
import { PostgresImageAssetRepository } from "./postgresImageAssetRepository.js"

const { connect, skip } = postgresTestDatabase()
const at = new Date("2026-12-10T10:00:00Z")

test(
    "PostgreSQL: ready assets page in a stable order without repeats (#80)",
    { skip },
    async () => {
        const { handle } = await connect()
        const images = new PostgresImageAssetRepository(handle)
        const run = randomUUID()
        const urls = Array.from(
            { length: 5 },
            (_, index) => `https://e.com/${run}/${index}.jpg`,
        )
        for (const [index, originUrl] of urls.entries()) {
            const pending = new ImageAsset({ originUrl, createdAt: at })
            await images.register(pending)
            if (index === 2) continue
            await images.save(
                pending.markReady(at, {
                    contentHash: `${run}-${index}`,
                    variants: { "160": `${run}/${index}/160.webp` },
                }),
            )
        }

        const seen: string[] = []
        let after: string | undefined
        do {
            const page = await images.listReady({ after, limit: 2 })
            assert.ok(page.assets.length <= 2)
            for (const asset of page.assets) {
                assert.equal(asset.status, "ready")
                seen.push(asset.originUrl)
            }
            after = page.next
        } while (after !== undefined)

        const mine = seen.filter((url) => url.includes(run))
        assert.deepEqual(
            [...mine].sort(),
            [urls[0], urls[1], urls[3], urls[4]].sort(),
        )
        assert.equal(new Set(seen).size, seen.length)
    },
)

/** The repository on a scratch database of its own: its queue is the test's alone. */
function onOwnDatabase(
    work: (
        images: PostgresImageAssetRepository,
        handle: DatabaseHandle,
    ) => Promise<void>,
) {
    return withScratchDatabase(async (pool) => {
        const handle = new DatabaseHandle(drizzle(pool, { schema }), pool)
        await work(new PostgresImageAssetRepository(handle), handle)
    })
}

async function queuedRows(handle: DatabaseHandle) {
    const result = await handle.current.execute<{
        key: string
        claimed_by: string | null
    }>(sql`select key, claimed_by from image_object_deletions order by key`)
    return result.rows
}

test(
    "PostgreSQL: claiming says which queued keys an asset lists and drops those from the queue (#80)",
    { skip },
    () =>
        onOwnDatabase(async (images, handle) => {
            const asset = new ImageAsset({
                originUrl: "https://e.com/cover.jpg",
                createdAt: at,
            })
            await images.register(asset)
            await images.save(
                asset.markReady(at, {
                    contentHash: "cover",
                    variants: { "480": "c/480.webp", "1200": "c/480.webp" },
                }),
            )
            await images.queueObjectDeletions(["c/original.jpg", "c/480.webp"])
            await images.queueObjectDeletions(["c/original.jpg"])

            assert.deepEqual(await images.claimObjectDeletions(10, "run-1"), [
                { key: "c/480.webp", inUse: true },
                { key: "c/original.jpg", inUse: false },
            ])
            assert.deepEqual(await queuedRows(handle), [
                { key: "c/original.jpg", claimed_by: "run-1" },
            ])
        }),
)

test(
    "PostgreSQL: a claimed key stays queued until its delete is finished; another run claims it again (#80)",
    { skip },
    () =>
        onOwnDatabase(async (images, handle) => {
            await images.queueObjectDeletions([
                "a/original.jpg",
                "b/original.png",
            ])

            assert.equal(
                (await images.claimObjectDeletions(1, "run-1")).length,
                1,
            )
            assert.deepEqual(
                (await images.claimObjectDeletions(10, "run-1")).map(
                    (row) => row.key,
                ),
                ["b/original.png"],
            )
            assert.deepEqual(await images.claimObjectDeletions(10, "run-1"), [])

            // run-1 stopped before deleting anything: run-2 gets both keys.
            assert.deepEqual(
                (await images.claimObjectDeletions(10, "run-2")).map(
                    (row) => row.key,
                ),
                ["a/original.jpg", "b/original.png"],
            )
            await images.finishObjectDeletions(["a/original.jpg"])
            assert.deepEqual(await queuedRows(handle), [
                { key: "b/original.png", claimed_by: "run-2" },
            ])
        }),
)

test(
    "PostgreSQL: saving an asset takes its keys off the deletion queue (review round 1, #80)",
    { skip },
    async () => {
        const { handle } = await connect()
        const images = new PostgresImageAssetRepository(handle)
        const run = randomUUID()
        const key = `${run}/160.webp`
        const other = `${run}/original.jpg`
        await images.queueObjectDeletions([key, other])
        const asset = new ImageAsset({
            originUrl: `https://e.com/${run}.jpg`,
            createdAt: at,
        })
        await images.register(asset)
        await images.save(
            asset.markReady(at, { contentHash: run, variants: { "160": key } }),
        )
        const left = await handle.current.execute<{ key: string }>(
            sql`select key from image_object_deletions where key like ${`${run}%`}`,
        )
        assert.deepEqual(
            left.rows.map((row) => row.key),
            [other],
        )
    },
)

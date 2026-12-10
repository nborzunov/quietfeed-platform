import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { sql } from "drizzle-orm"
import { ImageAsset } from "../../domain/images/imageAsset.js"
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

test(
    "PostgreSQL: claiming takes queued keys off the queue and says which an asset lists (#80)",
    { skip },
    async () => {
        const { handle } = await connect()
        const images = new PostgresImageAssetRepository(handle)
        const run = randomUUID()
        const listed = `${run}/480.webp`
        const orphan = `${run}/original.jpg`
        const asset = new ImageAsset({
            originUrl: `https://e.com/${run}.jpg`,
            createdAt: at,
        })
        await images.register(asset)
        await images.save(
            asset.markReady(at, {
                contentHash: run,
                variants: { "480": listed, "1200": listed },
            }),
        )

        await images.queueObjectDeletions([orphan, listed])
        await images.queueObjectDeletions([orphan])

        const claimed = await images.claimObjectDeletions(10_000)
        assert.deepEqual(
            claimed.filter((row) => row.key.startsWith(run)),
            [
                { key: listed, inUse: true },
                { key: orphan, inUse: false },
            ],
        )
        const left = await handle.current.execute(
            sql`select key from image_object_deletions where key like ${`${run}%`}`,
        )
        assert.deepEqual(left.rows, [])
    },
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

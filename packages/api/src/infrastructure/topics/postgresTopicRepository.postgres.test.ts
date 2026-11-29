import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { eq } from "drizzle-orm"
import { postgresTestDatabase } from "../../test/support/postgresTestDatabase.js"
import * as schema from "../db/schema.js"
import { PostgresTopicRepository } from "./postgresTopicRepository.js"

const { connect, skip } = postgresTestDatabase()
const base = new Date("2026-11-29T00:00:00.000Z")

async function seed() {
    const { db, handle } = await connect()
    const run = randomUUID()
    const userId = `topics-${run}`
    const link = (name: string) => `https://example.com/${run}/${name}.xml`
    await db
        .insert(schema.users)
        .values({ id: userId, email: `${userId}@example.com`, createdAt: base })
    await db.insert(schema.sources).values(
        ["a", "b", "gone"].map((name) => ({
            rssLink: link(name),
            lastFetchAt: base,
        })),
    )
    await db.insert(schema.subscriptions).values([
        { userId, rssLink: link("a") },
        { userId, rssLink: link("b") },
        { userId, rssLink: link("gone"), removedAt: base },
    ])
    return { db, handle, userId, link }
}

test(
    "a structure round-trips: nested Topics, moves and deletes that lift contents up",
    { skip },
    async () => {
        const { db, handle, userId, link } = await seed()
        const topics = new PostgresTopicRepository(handle)
        const empty = await topics.load(userId)
        assert.deepEqual(empty.topics, [])
        assert.deepEqual(
            empty.subscriptions.map((place) => place.rssLink).toSorted(),
            [link("a"), link("b")],
        )

        const nested = empty
            .createTopic({ id: `${userId}-tech`, name: "Tech" })
            .createTopic({
                id: `${userId}-code`,
                name: "Code",
                parentId: `${userId}-tech`,
            })
            .moveSubscription(link("a"), { parentId: `${userId}-code` })
            .moveSubscription(link("b"), { parentId: `${userId}-tech` })
        await handle.transaction(() => topics.save(empty, nested))
        const loaded = await topics.load(userId)
        const byId = (left: { id: string }, right: { id: string }) =>
            left.id.localeCompare(right.id)
        assert.deepEqual(
            loaded.topics.toSorted(byId),
            nested.topics.toSorted(byId),
        )
        assert.deepEqual(
            loaded.subscriptionsUnder(`${userId}-tech`).toSorted(),
            [link("a"), link("b")],
        )

        // An ended Subscription keeps its Topic until that Topic goes.
        await db
            .update(schema.subscriptions)
            .set({ topicId: `${userId}-code` })
            .where(eq(schema.subscriptions.rssLink, link("gone")))
        const lifted = loaded.deleteTopic(`${userId}-tech`)
        await handle.transaction(() => topics.save(loaded, lifted))
        const after = await topics.load(userId)
        assert.deepEqual(
            after.topics.map(({ id, parentId }) => [id, parentId]),
            [[`${userId}-code`, null]],
        )
        assert.equal(
            after.subscriptions.find((place) => place.rssLink === link("b"))
                ?.topicId,
            null,
        )

        const cleared = after.deleteTopic(`${userId}-code`)
        await handle.transaction(() => topics.save(after, cleared))
        const rows = await db
            .select({
                rssLink: schema.subscriptions.rssLink,
                topicId: schema.subscriptions.topicId,
                removedAt: schema.subscriptions.removedAt,
            })
            .from(schema.subscriptions)
            .where(eq(schema.subscriptions.userId, userId))
        assert.equal(rows.length, 3)
        assert.ok(rows.every((row) => row.topicId === null))
        assert.ok(rows.some((row) => row.removedAt !== null))
    },
)

test(
    "a saved restructure moves a Topic under a new one in a single save",
    { skip },
    async () => {
        const { handle, userId, link } = await seed()
        const topics = new PostgresTopicRepository(handle)
        const start = await topics.load(userId)
        const old = start.createTopic({ id: `${userId}-old`, name: "Old" })
        await handle.transaction(() => topics.save(start, old))
        let next = 0
        const restructured = old.restructure(
            {
                topics: [
                    { id: "draft", parentId: null, name: "New" },
                    { id: `${userId}-old`, parentId: "draft", name: "Old" },
                ],
                subscriptions: [
                    { rssLink: link("a"), topicId: `${userId}-old` },
                ],
                deletedTopicIds: [],
            },
            () => `${userId}-new-${++next}`,
        )
        await handle.transaction(() => topics.save(old, restructured))
        const loaded = await topics.load(userId)
        assert.deepEqual(
            loaded.topics.map(({ id, parentId }) => [id, parentId]).toSorted(),
            [
                [`${userId}-new-1`, null],
                [`${userId}-old`, `${userId}-new-1`],
            ],
        )
        assert.deepEqual(loaded.subscriptionsUnder(`${userId}-new-1`), [
            link("a"),
        ])
    },
)

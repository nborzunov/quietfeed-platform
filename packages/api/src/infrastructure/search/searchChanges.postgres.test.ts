import assert from "node:assert/strict"
import { test } from "node:test"
import { eq } from "drizzle-orm"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { posts } from "../db/schema.js"
import { testStorage } from "../../test/support/testStorage.js"

/*
 * Which writes record that a Post's search copy may be out of date. The triggers
 * of migration 0017 do it, so every way of writing a Post is covered here.
 */

const FEED = "https://a.example/feed"
const source = new Source({ rssLink: FEED, lastFetchAt: new Date() })

function post(
    id: string,
    changes: Partial<ConstructorParameters<typeof Post>[0]> = {},
) {
    return new Post({
        id,
        rssLink: FEED,
        title: `Title of ${id}`,
        link: `https://a.example/${id}`,
        publishedAt: new Date("2026-12-01T10:00:00Z"),
        content: "<p>Text</p>",
        contentSnippet: "Text",
        summary: "Text",
        ...changes,
    })
}

/** A Source with its Posts stored and every change so far processed. */
async function processed(...ids: string[]) {
    const storage = await testStorage({ sources: [source] })
    await storage.posts.saveAll(ids.map((id) => post(id)))
    await storage.searchChanges.forget(await storage.searchChanges.waiting(100))
    return storage
}

const waitingIds = async (storage: Awaited<ReturnType<typeof processed>>) =>
    (await storage.searchChanges.waiting(100)).map(({ postId }) => postId)

test("new and older Posts are recorded, oldest change first", async () => {
    const storage = await processed()
    await storage.posts.saveAll([post("new")])
    await storage.posts.addOlder([post("older")])
    assert.deepEqual(await waitingIds(storage), ["new", "older"])
})

test("saving a feed again unchanged, or with only another image or link, records nothing", async () => {
    const storage = await processed("a", "b")
    await storage.posts.saveAll([post("a"), post("b")])
    await storage.posts.addOlder([post("a")])
    await storage.posts.saveAll([
        post("a", {
            imageUrl: "https://a.example/new.png",
            link: "https://a.example/moved",
        }),
    ])
    assert.deepEqual(await waitingIds(storage), [])
})

test("each field a search uses records a change", async () => {
    for (const changes of [
        { title: "Another title" },
        { content: "<p>Other text</p>" },
        { contentSnippet: "Other text" },
        { summary: "Other text" },
        { publishedAt: undefined },
    ]) {
        const storage = await processed("a", "b")
        await storage.posts.saveAll([post("a", changes), post("b")])
        assert.deepEqual(
            await waitingIds(storage),
            ["a"],
            JSON.stringify(changes),
        )
    }
})

test("a Post that moves to another Source records a change", async () => {
    const storage = await processed("a")
    const moved = "https://b.example/feed"
    await storage.sources.save(
        new Source({ rssLink: moved, lastFetchAt: new Date() }),
    )
    await storage.db
        .update(posts)
        .set({ rssLink: moved })
        .where(eq(posts.id, "a"))
    assert.deepEqual(await waitingIds(storage), ["a"])
})

test("a rolled back Post write records nothing", async () => {
    const storage = await processed("a")
    await assert.rejects(
        storage.transaction(async () => {
            await storage.posts.saveAll([
                post("a", { title: "Never" }),
                post("b"),
            ])
            throw new Error("rolled back")
        }),
    )
    assert.deepEqual(await waitingIds(storage), [])
})

test("a Post that changes again while its change is processed stays recorded", async () => {
    const storage = await processed("a")
    await storage.posts.saveAll([post("a", { title: "Second" })])
    const processing = await storage.searchChanges.waiting(100)
    await storage.posts.saveAll([post("a", { title: "Third" })])

    await storage.searchChanges.forget(processing)
    await storage.searchChanges.reject(processing)

    const [left] = await storage.searchChanges.waiting(100)
    assert.equal(left?.postId, "a")
    assert.ok(left.revision > processing[0]!.revision)
})

test("a refused Post waits again only after an edit or a rebuild", async () => {
    const storage = await processed("a", "b")
    await storage.posts.saveAll([
        post("a", { title: "Refused" }),
        post("b", { title: "Refused too" }),
    ])
    await storage.searchChanges.reject(await storage.searchChanges.waiting(100))
    assert.deepEqual(await waitingIds(storage), [])
    assert.deepEqual(await storage.searchChanges.backlog(), {
        waiting: 0,
        rejected: 2,
        oldestSeconds: 0,
    })

    await storage.posts.saveAll([post("a", { title: "Accepted" })])
    assert.deepEqual(await waitingIds(storage), ["a"])

    await storage.searchChanges.retryRejected()
    assert.deepEqual((await waitingIds(storage)).toSorted(), ["a", "b"])
})

test("the backlog says how long the oldest change has waited", async () => {
    let now = new Date("2026-12-24T10:00:00Z")
    const storage = await testStorage({ sources: [source] }, () => now)
    assert.deepEqual(await storage.searchChanges.backlog(), {
        waiting: 0,
        rejected: 0,
        oldestSeconds: 0,
    })
    await storage.posts.saveAll([post("a")])
    now = new Date("2026-12-24T10:01:30Z")
    await storage.posts.saveAll([post("b")])
    assert.deepEqual(await storage.searchChanges.backlog(), {
        waiting: 2,
        rejected: 0,
        oldestSeconds: 90,
    })
})

test("processing never waits for a crawl that is still storing Posts", async () => {
    const storage = await processed("a", "b")
    await storage.posts.saveAll([
        post("a", { title: "Second" }),
        post("b", { title: "Second" }),
    ])
    const processing = await storage.searchChanges.waiting(100)
    let stored!: () => void
    const storing = new Promise<void>((resolve) => (stored = resolve))
    let commit!: () => void
    const committing = new Promise<void>((resolve) => (commit = resolve))
    const crawl = storage.transaction(async () => {
        await storage.posts.saveAll([post("b", { title: "Third" })])
        stored()
        await committing
    })
    await storing

    // Waiting here for the crawl's locks could deadlock with it.
    const outcome = await Promise.race([
        storage.searchChanges.forget(processing).then(() => "done"),
        new Promise((resolve) => setTimeout(resolve, 2_000, "waited")),
    ])
    commit()
    await crawl
    assert.equal(outcome, "done")
    assert.deepEqual(await waitingIds(storage), ["b"])
})

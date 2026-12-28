import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"
import type { Post } from "../../domain/posts/post.js"
import { rebuildSearchIndex } from "../../application/search/rebuildSearchIndex.js"
import {
    skipWithoutElasticsearch,
    startTestPostIndex,
    type TestPostIndex,
} from "../../test/support/elasticsearchContainer.js"
import { searchWorld } from "../../test/support/searchWorld.js"
import { replacing } from "../../test/support/testStorage.js"

/* A new index replaces the live one while Posts change and readers search. */

describe(
    "rebuilding the search index",
    { skip: skipWithoutElasticsearch() },
    () => {
        let elastic: TestPostIndex
        before(async () => {
            elastic = await startTestPostIndex()
        })
        after(() => elastic?.close())

        /** Runs `work` after the walk read its first batch, before it stores it. */
        function rebuildDeps(
            { storage }: Awaited<ReturnType<typeof searchWorld>>,
            work: () => Promise<void> = async () => {},
            batchSize = 2,
        ) {
            let ran = false
            return {
                changes: storage.searchChanges,
                posts: replacing(storage.posts, {
                    async listAfter(afterId, limit): Promise<Post[]> {
                        const batch = await storage.posts.listAfter(
                            afterId,
                            limit,
                        )
                        if (!ran) {
                            ran = true
                            await work()
                        }
                        return batch
                    },
                }),
                index: elastic.index,
                exclusively: async <T>(run: () => Promise<T>) => run(),
                batchSize,
            }
        }

        test("Posts added, edited and erased meanwhile are right afterwards, and searches work throughout (AC8)", async (t) => {
            const world = await searchWorld(t, elastic)
            await world.save("a", {
                edited: { title: "Battery draft" },
                kept: { title: "Battery kept" },
            })
            await world.save("d", { erased: { title: "Battery erased" } })
            await world.save("e", {
                erasedToo: { title: "Battery erased too" },
            })
            await world.sync()
            const count = async () =>
                (await world.search("anna", "battery")).count
            assert.equal(await count(), 2)

            const result = await rebuildSearchIndex(
                rebuildDeps(
                    world,
                    async () => {
                        await world.save("a", {
                            added: { title: "Battery added" },
                            edited: { title: "Battery final" },
                        })
                        await world.deleteAccount("carol")
                        assert.equal(await count(), 2)
                        // The sync job runs in the middle of the rebuild too.
                        await world.sync()
                        assert.equal(await count(), 3)
                        // Not synced before the rebuild ends.
                        await world.deleteAccount("dan")
                    },
                    // Everything stored so far is read before it all changes.
                    10,
                ),
            )

            assert.deepEqual(result, { indexed: 2, refused: [] })
            const right = [
                "added: Battery added",
                "edited: Battery final",
                "kept: Battery kept",
            ]
            assert.deepEqual(await world.indexed("battery"), right)
            await world.sync()
            assert.deepEqual(await world.indexed("battery"), right)
            assert.equal(await count(), 3)
        })

        test("a rebuild that stops halfway changes nothing readers see, and a second one finishes (AC9)", async (t) => {
            const world = await searchWorld(t, elastic)
            await world.save("a", {
                one: { title: "Battery one" },
                two: { title: "Battery two" },
                three: { title: "Battery three" },
            })
            await world.sync()
            const count = async () =>
                (await world.search("anna", "battery")).count

            await assert.rejects(
                rebuildSearchIndex(
                    rebuildDeps(world, async () => {
                        throw new Error("stopped")
                    }),
                ),
                /stopped/,
            )
            assert.equal(await count(), 3)
            // The unfinished index doesn't hold up the sync job.
            await world.save("a", { four: { title: "Battery four" } })
            assert.deepEqual(await world.sync(), { written: 1, refused: 0 })
            assert.equal(await count(), 4)

            const result = await rebuildSearchIndex(rebuildDeps(world))
            assert.equal(result.indexed, 4)
            assert.equal(await count(), 4)
        })

        test("a short outage in the middle is waited out", async (t) => {
            const world = await searchWorld(t, elastic)
            await world.save("a", {
                one: { title: "Battery one" },
                two: { title: "Battery two" },
                three: { title: "Battery three" },
            })
            const waits: number[] = []
            const result = await rebuildSearchIndex({
                ...rebuildDeps(world, async () => elastic.stop()),
                wait: async (ms) => {
                    waits.push(ms)
                    if (waits.length === 2) elastic.start()
                },
            })
            assert.deepEqual(result, { indexed: 3, refused: [] })
            assert.equal(waits.length, 2)
            assert.ok(waits[1]! > waits[0]!)
            assert.equal((await world.search("anna", "battery")).count, 3)
        })

        test("one that gives up leaves no second index to write to", async (t) => {
            const world = await searchWorld(t, elastic)
            await world.save("a", { one: { title: "Battery one" } })
            await assert.rejects(
                rebuildSearchIndex(
                    rebuildDeps(world, async () => {
                        throw new Error("stopped")
                    }),
                ),
                /stopped/,
            )
            const written: string[] = []
            elastic.beforeRequest(async (path) => {
                if (path.includes("_bulk")) written.push(path)
            })
            assert.deepEqual(await world.sync(), { written: 1, refused: 0 })
            assert.equal(written.length, 1)
        })

        test("a switch that Elasticsearch finishes late is not undone by the clean-up", async (t) => {
            const world = await searchWorld(t, elastic)
            await world.save("a", { one: { title: "Battery one" } })
            await world.sync()
            // The answer to the switch is lost; it happens just before the
            // clean-up changes anything.
            let lost = false
            elastic.beforeRequest(async (path) => {
                if (!lost) {
                    if (path !== "/_aliases") return
                    lost = true
                    return elastic.stop()
                }
                elastic.start()
                if (path.endsWith("/_alias")) return
                elastic.beforeRequest(undefined)
                await elastic.index.finishBuilding()
            })
            await assert.rejects(rebuildSearchIndex(rebuildDeps(world)))
            assert.equal((await world.search("anna", "battery")).count, 1)
        })

        test("one that can't clean up says so, and that another rebuild does", async (t) => {
            const world = await searchWorld(t, elastic)
            await world.save("a", { one: { title: "Battery one" } })
            await assert.rejects(
                rebuildSearchIndex({
                    ...rebuildDeps(world, async () => elastic.stop()),
                    wait: async () => {},
                }),
                /unfinished index is still there.*rebuild again/,
            )
        })

        test("an index says whether it follows this version's text rules", async (t) => {
            await searchWorld(t, elastic)
            assert.equal(await elastic.index.state(), "current")
            await elastic.index.drop()
            await assert.rejects(elastic.index.state(), /no live index/)
        })

        test("the first build indexes Posts stored before there was an index", async (t) => {
            const world = await searchWorld(t, elastic)
            await elastic.index.drop()
            await world.save("a", { one: { title: "Battery one" } })
            assert.match(
                (await world.sync()).unavailable ?? "",
                /no index to write to/,
            )
            assert.equal((await world.search("anna", "battery")).status, 503)

            await rebuildSearchIndex(rebuildDeps(world))
            assert.deepEqual((await world.search("anna", "battery")).ids, [
                "one",
            ])
        })

        test("a refused Post is named, doesn't stop the rebuild and is tried again after it", async (t) => {
            const world = await searchWorld(t, elastic)
            const longId = "long-".repeat(120)
            await world.save("a", {
                [longId]: { title: "Battery long" },
                one: { title: "Battery one" },
            })
            await world.sync()
            const { changes } = world.deps
            assert.equal((await changes.backlog()).rejected, 1)

            const result = await rebuildSearchIndex(rebuildDeps(world))
            assert.deepEqual(result, { indexed: 1, refused: [longId] })
            assert.deepEqual((await world.search("anna", "battery")).ids, [
                "one",
            ])
            assert.deepEqual(
                { ...(await changes.backlog()), oldestSeconds: 0 },
                { waiting: 1, rejected: 0, oldestSeconds: 0 },
            )
        })
    },
)

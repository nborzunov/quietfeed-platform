import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, before, describe, test } from "node:test"
import { JobRuntime } from "../infrastructure/queue/jobRuntime.js"
import {
    closeRedisConnection,
    createRedisConnection,
} from "../infrastructure/redis/redisConnection.js"
import { registerSearchJobs } from "../infrastructure/search/searchJobs.js"
import {
    skipWithoutElasticsearch,
    startTestPostIndex,
    type TestPostIndex,
} from "../test/support/elasticsearchContainer.js"
import {
    skipWithoutDocker,
    startRedisContainer,
} from "../test/support/redisContainer.js"
import {
    feedOf,
    hits,
    searchedPost,
    searchWorld,
} from "../test/support/searchWorld.js"

/*
 * Global search as a reader meets it: POST /search/posts on real PostgreSQL and
 * Elasticsearch, after `search.sync` ran. AC numbers are those of #30.
 */

describe("global search", { skip: skipWithoutElasticsearch() }, () => {
    let elastic: TestPostIndex
    before(async () => {
        elastic = await startTestPostIndex()
    })
    after(() => elastic?.close())

    test("a stored Post is found by a word in its text (AC1)", async (t) => {
        const world = await searchWorld(t, elastic)
        await world.save("a", {
            cells: {
                title: "What comes next",
                content: "<p>A new <b>battery</b> lasts for weeks.</p>",
            },
            other: { title: "Something else" },
        })
        await world.sync()

        const found = await world.search("anna", "battery")
        assert.equal(found.status, 200)
        assert.deepEqual(found.ids, ["cells"])
        assert.equal(found.count, 1)
        assert.equal(found.approximate, false)
        assert.equal(found.nextCursor, null)
        const [result] = found.results
        assert.deepEqual(result?.title, [
            { text: "What comes next", hit: false },
        ])
        assert.deepEqual(result.excerpt, [
            { text: "A new ", hit: false },
            { text: "battery", hit: true },
            { text: " lasts for weeks.", hit: false },
        ])
        assert.equal(result.post.sourceTitle, "Source a")
        assert.equal(result.post.subscribed, true)
    })

    test("a Post without content is found by its summary", async (t) => {
        const world = await searchWorld(t, elastic)
        await world.save("a", { short: { summary: "About lighthouses" } })
        await world.sync()
        assert.deepEqual((await world.search("anna", "lighthouse")).ids, [
            "short",
        ])
    })

    test("a Post edited while it is being indexed ends up with its newer text (AC5)", async (t) => {
        const world = await searchWorld(t, elastic)
        await world.save("a", { post: { title: "Draft" } })
        let edited = false
        elastic.beforeRequest(async (path) => {
            if (!path.includes("_bulk") || edited) return
            edited = true
            await world.save("a", { post: { title: "Final" } })
        })
        await world.sync()

        assert.ok(edited)
        assert.deepEqual((await world.search("anna", "final")).ids, ["post"])
        assert.deepEqual((await world.search("anna", "draft")).ids, [])
        assert.equal((await world.storage.searchChanges.backlog()).waiting, 0)
    })

    test("a delayed write never replaces a newer one, nor brings back an erased Post", async (t) => {
        const world = await searchWorld(t, elastic)
        const written = (id: string, title: string, revision: number) => ({
            postId: id,
            revision,
            post: searchedPost("a", id, { title }),
        })
        await world.save("a", {
            edited: { title: "Newer" },
            erased: { title: "Older" },
        })
        const { index } = elastic
        await index.write([
            written("edited", "Newer", 2_000),
            { postId: "erased", revision: 2_001 },
        ])
        await index.write([
            written("edited", "Older", 1_500),
            written("erased", "Older", 1_501),
        ])
        await index.refresh()
        assert.deepEqual((await world.search("anna", "older")).ids, [])
        assert.deepEqual((await world.search("anna", "newer")).ids, ["edited"])
    })

    test("a Post Elasticsearch refuses is set aside and the others are indexed (AC6)", async (t) => {
        const world = await searchWorld(t, elastic)
        const longId = "long-".repeat(120)
        await world.save("a", {
            before: { title: "Before battery" },
            // Refused with the whole request it is in: an id over 512 bytes.
            [longId]: { title: "Long battery" },
            after: { title: "After battery" },
        })
        assert.deepEqual(await world.sync(), { written: 2, refused: 1 })
        assert.deepEqual(
            (await world.search("anna", "battery")).ids.toSorted(),
            ["after", "before"],
        )
        assert.deepEqual(await world.storage.searchChanges.backlog(), {
            waiting: 0,
            rejected: 1,
            oldestSeconds: 0,
        })
        // Not tried again until it changes.
        assert.deepEqual(await world.sync(), { written: 0, refused: 0 })
        await world.save("a", { [longId]: { title: "Longer battery" } })
        assert.deepEqual(await world.sync(), { written: 0, refused: 1 })

        // Refused by itself, in a request that is accepted: an unreadable year.
        const copy = (id: string, publishedAt: Date) => ({
            postId: id,
            revision: 5_000,
            post: searchedPost("a", id, { publishedAt }),
        })
        assert.deepEqual(
            await elastic.index.write([
                copy("far", new Date("+012026-01-01T00:00:00Z")),
                copy("near", new Date("2026-01-01T00:00:00Z")),
            ]),
            ["refused", "written"],
        )
    })

    test("an erased account's Posts are not in results at once, nor in the index after a sync (AC7)", async (t) => {
        const world = await searchWorld(t, elastic)
        await world.save("a", { onlyAnna: { title: "Battery a" } })
        await world.save("b", { both: { title: "Battery b" } })
        await world.sync()
        await world.storage.userPosts.toggle("anna", "onlyAnna", "favorite")
        assert.deepEqual(await world.indexed("battery"), [
            "both: Battery b",
            "onlyAnna: Battery a",
        ])

        elastic.stop()
        await world.deleteAccount("anna")
        elastic.start()

        assert.deepEqual(
            await world.storage.userPosts.listByIds("boris", ["onlyAnna"]),
            [],
        )
        assert.deepEqual((await world.search("boris", "battery")).ids, ["both"])
        await world.sync()
        assert.deepEqual(await world.indexed("battery"), ["both: Battery b"])
    })

    test("each reader finds only what they may see, as of now (AC10)", async (t) => {
        const world = await searchWorld(t, elastic)
        await world.save("a", { a1: { title: "Battery a" } })
        await world.save("b", { b1: { title: "Battery b" } })
        await world.save("c", {
            c1: { title: "Battery c" },
            c2: { title: "Battery c, saved" },
            c3: { title: "Battery c, for later" },
        })
        await world.sync()
        const ids = async (reader: string) =>
            (await world.search(reader, "battery")).ids.toSorted()
        assert.deepEqual(await ids("anna"), ["a1", "b1"])
        assert.deepEqual(await ids("boris"), ["b1", "c1", "c2", "c3"])

        await world.storage.userPosts.toggle("boris", "c2", "favorite")
        await world.storage.userPosts.toggle("boris", "c3", "later")
        await world.storage.subscriptions.delete("boris", feedOf("c"))
        assert.deepEqual(await ids("boris"), ["b1", "c2", "c3"])
        const saved = await world.search("boris", "saved")
        assert.equal(saved.results[0]?.post.subscribed, false)
        assert.ok(saved.results[0].post.favoriteAt)

        await world.storage.userPosts.toggle("boris", "c2", "favorite")
        assert.deepEqual(await ids("boris"), ["b1", "c3"])
        assert.deepEqual(await ids("anna"), ["a1", "b1"])
    })

    test("words match by their beginning, form, phrase and exclusion (AC11)", async (t) => {
        const world = await searchWorld(t, elastic)
        await world.save("a", {
            battery: { title: "A better battery", content: "Made with tools" },
            car: { title: "Car battery", content: "For your car" },
            run: { title: "They run every day" },
            state: { title: "New cells", content: "The solid-state kind" },
            apart: { title: "A state of solid ground" },
            news: { title: "Новости дня" },
            tree: { title: "Лесная ёлка" },
        })
        await world.sync()
        const ids = async (q: string) =>
            (await world.search("anna", q)).ids.toSorted()

        assert.deepEqual(await ids("batt"), ["battery", "car"])
        assert.deepEqual(await ids("running "), ["run"])
        assert.deepEqual(await ids('"solid-state"'), ["state"])
        assert.deepEqual(await ids("solid state "), ["apart", "state"])
        assert.deepEqual(await ids("battery -car"), ["battery"])
        assert.deepEqual(await ids("новость "), ["news"])
        assert.deepEqual(await ids("елка "), ["tree"])
        // One word is in the title, the other in the text.
        assert.deepEqual(await ids("battery tools"), ["battery"])
        assert.deepEqual(await ids("battery nothing"), [])
        assert.deepEqual(await ids("-car"), [])
    })

    test("matches are marked in the title and the text", async (t) => {
        const world = await searchWorld(t, elastic)
        await world.save("a", {
            post: {
                title: "Batteries that run",
                content: `${"Before it. ".repeat(60)}One battery was running here.`,
            },
        })
        await world.sync()
        const [result] = (await world.search("anna", "run batt")).results
        assert.deepEqual(hits(result!.title), ["Batteries", "run"])
        assert.deepEqual(hits(result!.excerpt), ["battery", "running"])
        const excerpt = result!.excerpt.map(({ text }) => text).join("")
        assert.ok(excerpt.length <= 200, excerpt)
    })

    test("a typo finds similar words, only when nothing matches exactly (AC12)", async (t) => {
        const world = await searchWorld(t, elastic)
        await world.save("a", {
            one: { title: "One battery" },
            many: { title: "Many batteries" },
            better: { title: "A flat butter" },
            bitter: { title: "A flat bitter" },
        })
        await world.sync()
        const typo = await world.search("anna", "batery")
        assert.deepEqual(typo.ids.toSorted(), ["many", "one"])
        assert.equal(typo.approximate, true)

        const exact = await world.search("anna", "butter ")
        assert.deepEqual(exact.ids, ["better"])
        assert.equal(exact.approximate, false)

        const nothing = await world.search("anna", "zzzz")
        assert.deepEqual([nothing.count, nothing.approximate], [0, false])
        // An exclusion is never fuzzy, and a phrase never is.
        assert.equal((await world.search("anna", "batery -batery")).count, 2)
        assert.equal((await world.search("anna", '"one batery"')).count, 0)
    })

    test("a long search with many similar words is answered, not refused", async (t) => {
        const world = await searchWorld(t, elastic)
        // As many words as fit, each with 75 others one letter away.
        const letters = [..."abcdefghijklmnopqrstuvwxyz"]
        const typed = letters.concat(letters.slice(0, 14)).map(
            // Two different endings for the letters used twice.
            (letter, index) => `${letter}${index < 26 ? "qzx" : "wvk"}`,
        )
        const similar = typed.flatMap((word) =>
            [1, 2, 3].flatMap((at) =>
                letters
                    .map(
                        (letter) =>
                            word.slice(0, at) + letter + word.slice(at + 1),
                    )
                    .filter((other) => other !== word),
            ),
        )
        await world.save("a", {
            dictionary: {
                title: similar.join(" "),
                content: similar.join(" "),
            },
        })
        await world.sync()
        // Joined by hyphens they are still that many words.
        for (const between of [" ", "-"]) {
            const found = await world.search("anna", typed.join(between))
            assert.equal(found.status, 200)
            assert.deepEqual(found.ids, ["dictionary"])
            assert.equal(found.approximate, true)
        }
    })

    test("a short typo is found among many similar words", async (t) => {
        const world = await searchWorld(t, elastic)
        const others = [..."abcdefghijklmnopqrstuvwxyz"].flatMap((letter) => [
            `k${letter}ln`,
            `ki${letter}n`,
        ])
        await world.save("a", {
            wanted: { title: "Pottery kizz" },
            others: { title: others.slice(0, 40).join(" ") },
        })
        await world.sync()
        const found = await world.search("anna", "pottery kizn ")
        assert.deepEqual(found.ids, ["wanted"])
    })

    test("a match in the title comes before one in the text (AC13)", async (t) => {
        const world = await searchWorld(t, elastic)
        await world.save("a", {
            text: { title: "Energy", content: "Battery battery battery" },
            title: {
                title: "A long title that also has the word battery in it",
                content: "Nothing more about it here",
            },
        })
        await world.sync()
        for (const q of ["battery ", "batt"])
            assert.deepEqual((await world.search("anna", q)).ids, [
                "title",
                "text",
            ])
    })

    test("120 matches come in three pages without gaps or repeats, in every order (AC13)", async (t) => {
        const world = await searchWorld(t, elastic)
        const day = (n: number) => new Date(Date.UTC(2026, 0, 1 + n))
        await world.save(
            "a",
            Object.fromEntries(
                Array.from({ length: 120 }, (_, n) => [
                    `p${String(n).padStart(3, "0")}`,
                    {
                        title: `Battery ${n % 7 === 0 ? "battery" : n}`,
                        // Some undated, some from before 1970, some at the same time.
                        publishedAt:
                            n % 10 === 0
                                ? null
                                : n % 10 === 1
                                  ? new Date("1965-05-05T00:00:00Z")
                                  : day(Math.floor(n / 3)),
                    },
                ]),
            ),
        )
        await world.sync()
        for (const order of ["best", "newest", "oldest"]) {
            const seen: string[] = []
            const times: number[] = []
            const sizes: number[] = []
            let cursor: string | null = null
            do {
                const page = await world.search("anna", "battery", {
                    order,
                    ...(cursor ? { cursor } : {}),
                })
                assert.equal(page.count, 120)
                seen.push(...page.ids)
                times.push(
                    ...page.results.map(({ post }) =>
                        post.pubDate ? Date.parse(post.pubDate) : 0,
                    ),
                )
                sizes.push(page.ids.length)
                cursor = page.nextCursor
            } while (cursor)
            assert.deepEqual(sizes, [50, 50, 20], order)
            assert.equal(new Set(seen).size, 120, order)
            if (order !== "best")
                assert.deepEqual(
                    times,
                    times.toSorted((a, b) =>
                        order === "newest" ? b - a : a - b,
                    ),
                )
        }
    })

    test("a cursor only continues the search it came from", async (t) => {
        const world = await searchWorld(t, elastic)
        await world.save("a", {
            one: { title: "Battery one" },
            two: { title: "Battery two" },
        })
        await world.sync()
        const first = await world.search("anna", "battery", { limit: 1 })
        assert.ok(first.nextCursor)
        const continued = (options: object) =>
            world.search("anna", "battery", { limit: 1, ...options })
        const second = await continued({ cursor: first.nextCursor })
        assert.deepEqual([...first.ids, ...second.ids].toSorted(), [
            "one",
            "two",
        ])
        assert.equal(second.nextCursor, null)

        const forged = (value: unknown) =>
            Buffer.from(JSON.stringify(value)).toString("base64url")
        for (const options of [
            { cursor: first.nextCursor, order: "newest" },
            { cursor: "nonsense" },
            { cursor: forged(["best", false, false, [{ match: 1 }, 1, "a"]]) },
            { cursor: forged(["best", false, false, [1, "a"]]) },
        ]) {
            const refused = await continued(options)
            assert.deepEqual(
                [refused.status, refused.error],
                [400, "invalid-cursor"],
            )
        }
    })

    test("Kind and Source narrow the results and their count (AC14)", async (t) => {
        const world = await searchWorld(t, elastic)
        await world.save("a", { a1: { title: "Battery a" } })
        await world.save("b", { b1: { title: "Battery b" } })
        await world.save("c", { c1: { title: "Battery c" } })
        await world.sync()
        for (const [filters, ids] of [
            [{ kind: "posts" }, ["a1"]],
            [{ kind: "video" }, ["b1"]],
            [{ kind: "podcast" }, []],
            [{ source: feedOf("b") }, ["b1"]],
            [{ source: feedOf("b"), kind: "posts" }, []],
            // Another reader's Source, and one nobody has.
            [{ source: feedOf("c") }, []],
            [{ source: "https://unknown.example/feed" }, []],
        ] as const) {
            const found = await world.search("anna", "battery", filters)
            assert.equal(found.status, 200)
            assert.deepEqual(found.ids, ids, JSON.stringify(filters))
            assert.equal(found.count, ids.length)
        }
    })

    test("markup in a Post arrives as plain text (AC15)", async (t) => {
        const world = await searchWorld(t, elastic)
        await world.save("a", {
            post: {
                title: 'Battery <img src=x onerror="alert(1)"> &amp; more',
                content:
                    '<p>Fish &amp; battery<img src=x onerror="alert(1)">, written as &lt;img onerror&gt;</p>',
            },
        })
        await world.sync()
        const [result] = (await world.search("anna", "battery")).results
        const text = (pieces: { text: string }[]) =>
            pieces.map((piece) => piece.text).join("")
        assert.equal(
            text(result!.title),
            'Battery <img src=x onerror="alert(1)"> &amp; more',
        )
        assert.equal(
            text(result!.excerpt),
            "Fish & battery , written as <img onerror>",
        )
    })

    test("a reader who turned text off finds titles only, and nobody else changes (AC26)", async (t) => {
        const world = await searchWorld(t, elastic)
        await world.save("b", {
            text: { title: "Energy", content: "About a battery" },
            title: { title: "A battery", content: "It is in every car" },
        })
        await world.sync()
        assert.deepEqual(await world.searchInsidePosts("anna", false), {
            text: false,
        })

        const titles = await world.search("anna", "battery")
        assert.deepEqual(titles.ids, ["title"])
        assert.deepEqual(titles.results[0]?.excerpt, [])
        assert.deepEqual(hits(titles.results[0].title), ["battery"])
        assert.deepEqual((await world.search("anna", "battery -car")).ids, [
            "title",
        ])
        assert.deepEqual((await world.search("anna", "energy about")).ids, [])
        assert.equal((await world.search("boris", "battery")).count, 2)
        assert.equal((await world.search("boris", "battery -car")).count, 1)

        await world.searchInsidePosts("anna", true)
        assert.equal((await world.search("anna", "battery")).count, 2)
    })

    test("with text off, typos match titles only and earlier pages don't continue (AC27)", async (t) => {
        const world = await searchWorld(t, elastic)
        await world.save("a", {
            text: { title: "Energy", content: "About a battery" },
            one: { title: "A battery" },
            two: { title: "Two batteries" },
        })
        await world.sync()
        const before = await world.search("anna", "battery", { limit: 1 })
        await world.searchInsidePosts("anna", false)

        const typo = await world.search("anna", "batery")
        assert.deepEqual(typo.ids.toSorted(), ["one", "two"])
        assert.equal(typo.approximate, true)
        const refused = await world.search("anna", "battery", {
            limit: 1,
            cursor: before.nextCursor,
        })
        assert.deepEqual(
            [refused.status, refused.error],
            [400, "invalid-cursor"],
        )
    })

    test(
        "an outage loses nothing and fails no job (AC4)",
        { skip: skipWithoutDocker() },
        async (t) => {
            const world = await searchWorld(t, elastic)
            const redis = await startRedisContainer()
            t.after(() => redis.remove())
            const producer = createRedisConnection(redis.url, "producer")
            const worker = createRedisConnection(redis.url, "worker")
            const warnings: string[] = []
            const log = {
                debug() {},
                info() {},
                warn: (_: object, message: string) =>
                    void warnings.push(message),
                error: (_: object, message: string) =>
                    void warnings.push(message),
            }
            const jobs = new JobRuntime({
                producer,
                worker,
                prefix: `t-${randomUUID()}`,
                log: { ...log, warn() {} },
            })
            const { log: _log, ...deps } = world.deps
            let time = 0
            const reported: string[] = []
            registerSearchJobs(jobs, deps, {
                log,
                everyMs: 3_600_000,
                now: () => time,
                report: (problem) => void reported.push(problem),
            })
            jobs.start()
            t.after(async () => {
                await jobs.close()
                await closeRedisConnection(producer)
                await closeRedisConnection(worker)
            })
            await jobs.schedulersReady()
            const run = async () => {
                const job = await jobs.enqueue("search.sync", {})
                for (;;) {
                    const state = await job.getState()
                    if (state === "completed" || state === "failed")
                        return state
                    await new Promise((resolve) => setTimeout(resolve, 20))
                }
            }

            elastic.stop()
            await world.save("a", { post: { title: "Battery" } })
            assert.equal(await run(), "completed")
            assert.equal(await run(), "completed")
            assert.equal(
                (await world.storage.searchChanges.backlog()).waiting,
                1,
            )
            assert.equal((await jobs.deadLetterCounts()).search, 0)
            // Two runs or more met the outage; it is logged once.
            assert.deepEqual(warnings, [
                "search index is behind: Elasticsearch is unavailable",
            ])

            assert.deepEqual(reported, [])
            time += 600_000
            assert.equal(await run(), "completed")
            assert.deepEqual(reported, ["search_index_unavailable"])

            elastic.start()
            assert.equal(await run(), "completed")
            await elastic.index.refresh()
            assert.deepEqual((await world.search("anna", "battery")).ids, [
                "post",
            ])
        },
    )
})

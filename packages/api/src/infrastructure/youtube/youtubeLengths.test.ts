import assert from "node:assert/strict"
import { test } from "node:test"
import { youtubeLengths } from "./youtubeLengths.js"

const ids = (count: number) =>
    Array.from({ length: count }, (_, index) => `video-${index}`)

function world(answer: (asked: string[]) => Response | Error, apiKey?: string) {
    const batches: string[][] = []
    const logged: unknown[] = []
    let clock = 0
    const lengths = youtubeLengths({
        apiKey,
        fetchApi: async (input) => {
            const url = new URL(String(input))
            assert.equal(url.pathname, "/youtube/v3/videos")
            const asked = url.searchParams.get("id")!.split(",")
            batches.push(asked)
            const found = answer(asked)
            if (found instanceof Error) throw found
            return found
        },
        log: { warn: (...entry) => logged.push(entry) },
        now: () => clock,
    })
    return { batches, lengths, logged, pass: (ms: number) => (clock += ms) }
}

const answered = (asked: string[]) =>
    Response.json({
        items: asked.map((id) => ({
            id,
            contentDetails: { duration: id === "video-1" ? "P0D" : "PT1H2M3S" },
        })),
    })

test("videos are asked for 50 at a time; a live one has no length", async () => {
    const { batches, lengths } = world(answered, "key")
    const told = await lengths.of(ids(120))
    assert.deepEqual(
        batches.map((batch) => batch.length),
        [50, 50, 20],
    )
    assert.equal(told.size, 119)
    assert.equal(told.get("video-0"), 3723)
    assert.equal(told.has("video-1"), false)
})

test("without a key nothing is asked", async () => {
    const { batches, lengths } = world(answered)
    assert.equal((await lengths.of(ids(3))).size, 0)
    assert.deepEqual(batches, [])
})

test("a used-up quota is no failure, and is not asked again for an hour", async () => {
    let used = true
    const { batches, lengths, pass } = world(
        (asked) =>
            used ? new Response("{}", { status: 403 }) : answered(asked),
        "key",
    )
    assert.equal((await lengths.of(ids(60))).size, 0)
    await lengths.of(ids(1))
    assert.equal(batches.length, 1)
    used = false
    pass(60 * 60 * 1000)
    assert.equal((await lengths.of(ids(1))).size, 1)
})

test("an outage is no failure, and no log names the key", async () => {
    const { lengths, logged } = world(
        () => new Error("fetch failed: ?key=secret-key"),
        "secret-key",
    )
    assert.equal((await lengths.of(ids(1))).size, 0)
    assert.equal(logged.length, 1)
    assert.doesNotMatch(JSON.stringify(logged), /secret-key/)
})

test("a live video is not asked about again at every check", async () => {
    const { batches, lengths, pass } = world(answered, "key")
    await lengths.of(["video-1"])
    await lengths.of(["video-1", "video-2"])
    assert.deepEqual(batches, [["video-1"], ["video-2"]])
    pass(6 * 60 * 60 * 1000)
    await lengths.of(["video-1"])
    assert.equal(batches.length, 3)
})

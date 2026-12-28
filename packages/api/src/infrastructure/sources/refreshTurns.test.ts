import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import {
    RefreshesBusy,
    type RefreshMode,
} from "../../domain/sources/refreshPolicy.js"
import { poolConfig, refreshConnections } from "../db/poolConfig.js"
import { REFRESH_TURN_WAIT_MS, RefreshTurns } from "./refreshTurns.js"

/** Lets everything that can go on do so. */
const settled = () => new Promise((resolve) => setImmediate(resolve))

/** Refreshes that run until they are finished by hand. */
function refreshes() {
    const turns = new RefreshTurns()
    const running: { name: string; finish: () => void }[] = []
    const start = (mode: RefreshMode, name: string = mode) =>
        turns.run(
            mode,
            () =>
                new Promise<void>((resolve) => {
                    running.push({ name, finish: resolve })
                }),
        )
    return {
        names: () => running.map(({ name }) => name),
        start,
        startMany(mode: RefreshMode, count: number) {
            for (let index = 0; index < count; index += 1) void start(mode)
        },
        async finish(name: string) {
            const index = running.findIndex((one) => one.name === name)
            assert.ok(index >= 0, `${name} is not running`)
            running.splice(index, 1)[0]!.finish()
            await settled()
        },
    }
}

function mockTimers(t: TestContext) {
    t.mock.timers.enable({ apis: ["setTimeout"] })
}

test("refreshes leave a clear share of the database connections free", () => {
    assert.ok(poolConfig.max - refreshConnections.total >= 8)
})

test("neither readers nor the scheduled crawl can take every turn", async (t) => {
    mockTimers(t)
    const { total, readers, automatic } = refreshConnections
    const crawlFirst = refreshes()
    crawlFirst.startMany("automatic", total)
    crawlFirst.startMany("manual", total)
    await settled()
    const names = crawlFirst.names()
    assert.equal(names.filter((name) => name === "automatic").length, automatic)
    assert.equal(names.length, total)

    const readersFirst = refreshes()
    readersFirst.startMany("preview", total)
    readersFirst.startMany("automatic", total)
    await settled()
    const others = readersFirst.names()
    assert.equal(others.filter((name) => name === "preview").length, readers)
    assert.equal(others.length, total)
})

test("a free turn goes to the reader who waited longest, before the crawl", async (t) => {
    mockTimers(t)
    const { total, automatic } = refreshConnections
    const { names, start, startMany, finish } = refreshes()
    startMany("manual", total - automatic + 1)
    startMany("automatic", automatic - 1)
    void start("automatic", "crawled")
    void start("preview", "first")
    void start("manual", "second")
    await settled()
    assert.equal(names().length, total)

    await finish("automatic")
    assert.equal(names().at(-1), "first")
    await finish("automatic")
    assert.equal(names().at(-1), "second")
    await finish("automatic")
    assert.equal(names().at(-1), "crawled")
})

test("a refresh whose turn does not come in time ends with RefreshesBusy and leaves the line", async (t) => {
    mockTimers(t)
    const { names, start, startMany, finish } = refreshes()
    startMany("manual", refreshConnections.readers)
    const late = assert.rejects(start("manual", "late"), RefreshesBusy)
    t.mock.timers.tick(REFRESH_TURN_WAIT_MS)
    await late

    void start("manual", "next")
    await finish("manual")
    assert.equal(names().at(-1), "next")
    // Its wait is over: the time limit is for the turn, not for the refresh.
    t.mock.timers.tick(REFRESH_TURN_WAIT_MS)
    await finish("next")
})

test("a refresh that fails gives its turn back", async () => {
    const turns = new RefreshTurns()
    for (let count = 0; count <= refreshConnections.total; count += 1)
        await assert.rejects(
            turns.run("manual", async () => {
                throw new Error("down")
            }),
            /down/,
        )
})

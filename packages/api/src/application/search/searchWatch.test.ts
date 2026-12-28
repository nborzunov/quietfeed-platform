import assert from "node:assert/strict"
import { test } from "node:test"
import { searchWatch, type SearchHealth } from "./searchWatch.js"

const MINUTE = 60_000
const healthy: SearchHealth = { index: "current", oldestSeconds: 0 }

function setup() {
    let time = 0
    const reported: string[] = []
    const check = searchWatch({
        now: () => time,
        report: (problem) => void reported.push(problem),
    })
    return {
        reported,
        at(minutes: number, health: Partial<SearchHealth> = {}) {
            time = minutes * MINUTE
            check({ ...healthy, ...health })
        },
    }
}

test("a short outage or a normal backlog is not reported", () => {
    const { at, reported } = setup()
    at(0)
    at(1, { index: "unavailable", oldestSeconds: 60 })
    at(9, { index: "unavailable", oldestSeconds: 540 })
    at(10)
    at(12, { index: "unavailable" })
    at(20, { index: "unavailable" })
    assert.deepEqual(reported, [])
})

test("an index that stays away is reported though no Post changed, and again every hour", () => {
    const { at, reported } = setup()
    at(0, { index: "unavailable" })
    at(10, { index: "unavailable" })
    at(30, { index: "unavailable" })
    assert.deepEqual(reported, ["search_index_unavailable"])
    at(70, { index: "unavailable" })
    assert.equal(reported.length, 2)
})

test("changes that wait too long are reported though the index answers", () => {
    const { at, reported } = setup()
    at(0, { oldestSeconds: 601 })
    assert.deepEqual(reported, ["search_index_behind"])
})

test("a second outage is reported within the hour of the first", () => {
    const { at, reported } = setup()
    at(0, { index: "unavailable" })
    at(10, { index: "unavailable" })
    at(15)
    at(20, { index: "unavailable" })
    at(30, { index: "unavailable" })
    assert.equal(reported.length, 2)
})

test("an index built for older text rules is reported at once: it needs a rebuild", () => {
    const { at, reported } = setup()
    at(0, { index: "outdated" })
    at(5, { index: "outdated" })
    assert.deepEqual(reported, ["search_index_outdated"])
})

test("a short outage doesn't repeat a problem reported within the hour", () => {
    const { at, reported } = setup()
    at(0, { index: "outdated" })
    at(1, { index: "unavailable" })
    at(2, { index: "outdated" })
    assert.deepEqual(reported, ["search_index_outdated"])
})

test("two problems that take turns are each reported once an hour", () => {
    const { at, reported } = setup()
    for (let minute = 0; minute < 20; minute += 2) {
        at(minute, { oldestSeconds: 700 })
        at(minute + 1, { index: "unavailable", oldestSeconds: 700 })
    }
    assert.deepEqual(reported, [
        "search_index_behind",
        "search_index_unavailable",
    ])
})

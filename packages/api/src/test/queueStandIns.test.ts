import assert from "node:assert/strict"
import { globSync, readFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"

const SRC = path.resolve(import.meta.dirname, "..")
/** What the queue interfaces of `src/application` ask for. */
const METHODS = "enqueue|enqueueImport|enqueuePage|hurryPage|pageFailed"
/** A method, or a property holding a function, of one of those names; not a call. */
const DEFINITION = new RegExp(
    `\\basync\\s+(?:${METHODS})\\s*(?:<[^>]*>)?\\(|\\b(?:${METHODS})\\s*:|^\\s*(?:${METHODS})\\s*\\([^)]*\\)\\s*(?::[^{;]+)?\\{`,
    "m",
)
const ALLOWED = [
    // Queues nothing and claims nothing about queues.
    "test/support/featuresOff.ts",
    // The real runtime, with short retries.
    "test/support/testQueues.ts",
    // The examples below.
    "test/queueStandIns.test.ts",
]

test("no test writes its own job queue: `testQueues` has the real ones (ADR 0003)", () => {
    const files = [
        ...globSync("**/*.test.ts", { cwd: SRC }),
        ...globSync("test/**/*.ts", { cwd: SRC }),
    ]
    assert.ok(files.length > 100)
    const standIns = [...new Set(files)].filter(
        (file) =>
            !ALLOWED.includes(file) &&
            DEFINITION.test(readFileSync(path.join(SRC, file), "utf8")),
    )
    assert.deepEqual(standIns, [])
})

test("the check sees a stand-in however it is written, and leaves calls alone", () => {
    for (const standIn of [
        "queue: { async enqueuePage() {} }",
        "{ hurryPage: async () => {} }",
        "class Q {\n    pageFailed(job: Job): Promise<boolean> {\n",
        "async enqueue(deliveryId) {",
    ])
        assert.match(standIn, DEFINITION)
    for (const call of [
        "await queue.enqueue(id)",
        "await queue.enqueuePage({\n",
        "emailDeliveries.enqueue(first),",
    ])
        assert.doesNotMatch(call, DEFINITION)
})

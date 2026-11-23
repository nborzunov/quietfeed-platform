import assert from "node:assert/strict"
import { test } from "node:test"
import { JOB_NAMES, QUEUE_NAMES } from "../../domain/events/catalog.js"
import { deterministicJobId, JOB_QUEUES } from "./jobs.js"

test("the same work always gets the same job ID", () => {
    assert.equal(
        deterministicJobId("email.deliver", "notification-1", "email"),
        deterministicJobId("email.deliver", "notification-1", "email"),
    )
    assert.notEqual(
        deterministicJobId("email.deliver", "notification-1"),
        deterministicJobId("image.archive", "notification-1"),
    )
})

test("job ID parts cannot collide or use BullMQ's reserved separator", () => {
    const id = deterministicJobId(
        "image.archive",
        "https://example.com/a|b",
        "c",
    )
    assert.ok(!id.includes(":"))
    assert.notEqual(
        deterministicJobId("image.archive", "a|b", "c"),
        deterministicJobId("image.archive", "a", "b|c"),
    )
    assert.throws(() => deterministicJobId("crawl.run"))
})

test("every job runs on a known queue", () => {
    for (const name of JOB_NAMES) {
        assert.ok(QUEUE_NAMES.includes(JOB_QUEUES[name]), name)
    }
})

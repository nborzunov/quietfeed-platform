import assert from "node:assert/strict"
import { test } from "node:test"
import type { EventPayloads } from "../../domain/events/payloads.js"
import { parseEventPayload } from "../../domain/events/payloads.js"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { MemoryEventBus } from "../../infrastructure/events/memoryEventBus.js"
import { testStorage } from "../../test/support/testStorage.js"
import { testUser } from "../../test/support/testUser.js"
import { refreshSource } from "./refreshSource.js"
import { refreshStateView } from "./refreshEvents.js"
import { fetchedItems } from "../../test/support/fetchedItems.js"
import { featuresOff } from "../../test/support/featuresOff.js"

const rssLink = "https://example.com/feed"
const now = new Date("2026-11-08T12:00:00Z")

async function world(fetch: () => Promise<never> | Promise<unknown>) {
    const store = await testStorage({
        users: [testUser("ada")],
        sources: [
            new Source({
                rssLink,
                title: "Source",
                lastFetchAt: new Date("2026-11-08T10:00:00Z"),
            }),
        ],
        subscriptions: [new Subscription({ userId: "ada", rssLink })],
    })
    const events = new MemoryEventBus<EventPayloads>()
    const deps = {
        ...featuresOff,
        ...store,
        events,
        feeds: { fetch } as never,
    }
    return { deps, events }
}

test("a refresh announces refreshing, then succeeded with the stored state, to the Source's subscribers", async () => {
    const { deps, events } = await world(async () => ({
        title: "Source",
        fetchedAt: now,
        items: fetchedItems([
            new Post({
                id: "p",
                rssLink,
                title: "p",
                link: "https://example.com/p",
                content: "",
                contentSnippet: "",
                summary: "",
            }),
        ]),
    }))
    await refreshSource(rssLink, deps, "manual", now)
    const states = events.published.filter(
        (e) => e.name === "source.refreshState",
    )
    assert.deepEqual(
        states.map(
            (e) => (e.payload as EventPayloads["source.refreshState"]).status,
        ),
        ["refreshing", "succeeded"],
    )
    const done = parseEventPayload("source.refreshState", states[1]!.payload)
    assert.equal(done.rssLink, rssLink)
    assert.equal(done.refresh.manualAt, now.getTime())
    assert.equal(done.lastFetchAt, now.toISOString())
    assert.equal("attemptAt" in done.refresh, false)
})

test("a failed refresh announces failed with its error code; a refresh in cooldown announces nothing", async () => {
    const { deps, events } = await world(async () => {
        throw new Error("getaddrinfo ENOTFOUND internal.example")
    })
    await assert.rejects(refreshSource(rssLink, deps, "manual", now))
    const states = events.published
        .filter((e) => e.name === "source.refreshState")
        .map((e) => e.payload as EventPayloads["source.refreshState"])
    assert.deepEqual(
        states.map((s) => s.status),
        ["refreshing", "failed"],
    )
    // A stable code, never the stored error text.
    assert.equal(states[1]!.refresh.error, "source-unavailable")

    events.published.length = 0
    await refreshSource(
        rssLink,
        deps,
        "manual",
        new Date(now.getTime() + 1000),
    ).catch(() => {})
    assert.equal(
        events.published.filter((e) => e.name === "source.refreshState").length,
        0,
    )
})

test("the refresh view names a removed Source and hides stored error text", () => {
    assert.equal(
        refreshStateView({ error: "Source was not found (404)", removed: true })
            .error,
        "source-removed",
    )
    assert.equal(
        refreshStateView({ error: "Provider unavailable (503)" }).error,
        "source-unavailable",
    )
    assert.equal("error" in refreshStateView({ manualAt: 1 }), false)
})

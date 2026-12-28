import assert from "node:assert/strict"
import { test } from "node:test"
import {
    eventAudience,
    eventPayloadSchemas,
    parseEventPayload,
    type EventPayloads,
} from "./payloads.js"

const samples: EventPayloads = {
    "notification.created": {
        userId: "u",
        notificationId: "n",
        type: "new_post",
        createdAt: "2026-11-23T12:00:00.000Z",
    },
    "unread.changed": {
        userId: "u",
        kind: "posts",
        unreadTotal: 3,
        sources: [{ rssLink: "s", unreadCount: 3 }],
    },
    "source.refreshState": {
        rssLink: "s",
        status: "succeeded",
        refresh: { dueAt: 1 },
        lastFetchAt: "2026-11-23T12:00:00.000Z",
    },
    "source.olderPosts": { rssLink: "s", state: "loading", loaded: 0 },
    "posts.discovered": { userId: "u", rssLink: "s", postIds: ["p"] },
    "userPost.changed": {
        userId: "u",
        postId: "p",
        rssLink: "s",
        read: true,
        favoriteAt: null,
        laterAt: "2026-11-23T12:00:00.000Z",
    },
    "userPosts.readChanged": {
        userId: "u",
        read: true,
        rssLinks: ["s"],
        count: 2,
    },
    "import.progress": {
        userId: "u",
        runId: "r",
        state: "running",
        total: 3,
        done: 2,
        subscribed: 1,
        alreadySubscribed: 0,
        failed: 1,
    },
}

test("every event has a schema, and samples round-trip", () => {
    assert.deepEqual(Object.keys(eventPayloadSchemas).sort(), [
        "import.progress",
        "notification.created",
        "posts.discovered",
        "source.olderPosts",
        "source.refreshState",
        "unread.changed",
        "userPost.changed",
        "userPosts.readChanged",
    ])
    for (const name of Object.keys(samples) as (keyof EventPayloads)[])
        assert.deepEqual(parseEventPayload(name, samples[name]), samples[name])
    assert.deepEqual(
        parseEventPayload("unread.changed", {
            userId: "u",
            kind: "notifications",
            unreadCount: 0,
        }),
        { userId: "u", kind: "notifications", unreadCount: 0 },
        "an API instance from before unread sequences sends none",
    )
    const ordered = {
        userId: "u",
        kind: "notifications",
        unreadCount: 2,
        unreadSequence: 7,
    }
    assert.deepEqual(parseEventPayload("unread.changed", ordered), ordered)
})

test("payloads route to one user, or to a Source's subscribers", () => {
    assert.deepEqual(
        eventAudience("source.refreshState", samples["source.refreshState"]),
        { rssLink: "s" },
    )
    assert.deepEqual(
        eventAudience("source.olderPosts", samples["source.olderPosts"]),
        { rssLink: "s" },
    )
    for (const name of [
        "notification.created",
        "unread.changed",
        "posts.discovered",
        "userPost.changed",
    ] as const)
        assert.deepEqual(eventAudience(name, samples[name]), { userId: "u" })
})

test("malformed payloads are rejected", () => {
    assert.throws(() =>
        parseEventPayload("notification.created", {
            ...samples["notification.created"],
            type: "push",
        }),
    )
    assert.throws(() =>
        parseEventPayload("posts.discovered", {
            userId: "u",
            rssLink: "s",
            postIds: [],
        }),
    )
    assert.throws(() => parseEventPayload("userPost.changed", { userId: "u" }))
})

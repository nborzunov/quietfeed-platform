import { test } from "node:test"
import assert from "node:assert/strict"
import { InvalidUserPost, UserPost } from "./userPost.js"

const post = (input: Partial<ConstructorParameters<typeof UserPost>[0]> = {}) =>
    new UserPost({
        userId: "u",
        postId: "p",
        rssLink: "https://feed",
        readState: "unread",
        ...input,
    })
const at = new Date("2026-11-29T10:00:00Z")

test("recording playback keeps the position and leaves an unfinished Post unread", () => {
    const played = post().recordPlayback(
        { position: 300, duration: 1800 },
        at,
        "video",
    )
    assert.equal(played.readState, "unread")
    assert.deepEqual(played.playback, {
        position: 300,
        duration: 1800,
        updatedAt: at,
    })
})

test("a Post becomes read when its playback reaches about 90%", () => {
    const played = post({
        playback: { position: 1500, duration: 1800, updatedAt: at },
    }).recordPlayback({ position: 1630, duration: 1800 }, at, "video")
    assert.equal(played.readState, "read")
    assert.equal(played.playback?.position, 1630)
})

test("a finished Post marked unread stays unread while it plays on", () => {
    const played = post({
        playback: { position: 1700, duration: 1800, updatedAt: at },
    }).recordPlayback({ position: 1750, duration: 1800 }, at, "video")
    assert.equal(played.readState, "unread")
})

test("toggling read keeps the saved position", () => {
    const playback = { position: 300, duration: 1800, updatedAt: at }
    const read = post({ playback }).toggleRead()
    assert.equal(read.readState, "read")
    assert.deepEqual(read.playback, playback)
    assert.deepEqual(read.toggleRead().playback, playback)
})

test("a position must be whole seconds within a positive duration", () => {
    assert.throws(
        () =>
            post().recordPlayback({ position: -1, duration: 10 }, at, "video"),
        InvalidUserPost,
    )
    assert.throws(
        () =>
            post().recordPlayback({ position: 11, duration: 10 }, at, "video"),
        InvalidUserPost,
    )
    assert.throws(
        () =>
            post().recordPlayback({ position: 1.5, duration: 10 }, at, "video"),
        InvalidUserPost,
    )
    assert.throws(
        () => post().recordPlayback({ position: 0, duration: 0 }, at, "video"),
        InvalidUserPost,
    )
})

test("a stored state that equals the default reads exactly like no state", () => {
    const stored = post({ readState: "read" })
    assert.equal(stored.isDefault, true)
    assert.deepEqual(
        UserPost.byDefault({
            userId: "u",
            postId: "p",
            rssLink: "https://feed",
        }),
        stored,
    )
    assert.equal(stored.toggleRead().isDefault, false)
    assert.equal(stored.toggleCollection("later", at).isDefault, false)
    assert.equal(
        stored.recordPlayback({ position: 1, duration: 10 }, at, "video")
            .isDefault,
        false,
    )
})

test("an article keeps no playback position", () => {
    assert.throws(
        () => post().recordPlayback({ position: 1, duration: 10 }, at, "posts"),
        InvalidUserPost,
    )
})

test("a muted Post is read until the reader unmutes it or marks it unread", () => {
    const muted = post().muted({ kind: "rule", ruleId: "r" }, at)
    assert.equal(muted.readState, "read")
    assert.deepEqual(muted.mute, { kind: "rule", ruleId: "r", at })
    assert.equal(muted.isDefault, false)
    assert.throws(
        () => post({ readState: "unread", mute: { kind: "short", at } }),
        InvalidUserPost,
    )
    assert.equal(muted.unmuted().isDefault, true)
    const unread = muted.toggleRead()
    assert.deepEqual([unread.readState, unread.mute], ["unread", undefined])
    // Saving a muted Post doesn't unmute it.
    assert.ok(muted.toggleCollection("later").mute)
})

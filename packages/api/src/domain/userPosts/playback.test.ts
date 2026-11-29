import { test } from "node:test"
import assert from "node:assert/strict"
import {
    finishesPlayback,
    keepsPlayback,
    playbackProgress,
    resumePosition,
    secondsLeft,
    showsPlaybackProgress,
    toPlayback,
} from "./playback.js"

test("progress is the share of the duration played, kept between 0 and 1", () => {
    assert.equal(playbackProgress({ position: 300, duration: 1200 }), 0.25)
    assert.equal(playbackProgress({ position: 1500, duration: 1200 }), 1)
    assert.equal(playbackProgress(undefined), 0)
})

test("a row shows progress above 0% and below about 90%", () => {
    assert.equal(showsPlaybackProgress(undefined), false)
    assert.equal(showsPlaybackProgress({ position: 0, duration: 600 }), false)
    assert.equal(showsPlaybackProgress({ position: 1, duration: 600 }), true)
    assert.equal(showsPlaybackProgress({ position: 539, duration: 600 }), true)
    assert.equal(showsPlaybackProgress({ position: 540, duration: 600 }), false)
})

test("playback finishes when it crosses about 90%, once", () => {
    const at = (position: number) => ({ position, duration: 1000 })
    assert.equal(finishesPlayback(undefined, at(900)), true)
    assert.equal(finishesPlayback(at(850), at(905)), true)
    assert.equal(finishesPlayback(at(850), at(899)), false)
    // Already past it: marking the Post unread with `m` and playing on keeps it unread.
    assert.equal(finishesPlayback(at(920), at(950)), false)
    // Starting over and playing to the end again finishes it again.
    assert.equal(finishesPlayback(at(10), at(990)), true)
})

test("playback resumes from an unfinished position, and starts over after the end", () => {
    assert.equal(resumePosition(undefined), 0)
    assert.equal(resumePosition({ position: 95, duration: 1800 }), 95)
    assert.equal(resumePosition({ position: 1700, duration: 1800 }), 0)
})

test("the time left is the rest of the duration", () => {
    assert.equal(secondsLeft({ position: 360, duration: 1800 }), 1440)
    assert.equal(secondsLeft({ position: 2000, duration: 1800 }), 0)
})

test("a reported position becomes whole seconds within the duration", () => {
    assert.deepEqual(toPlayback(12.6, 1800.4), {
        position: 13,
        duration: 1800,
    })
    assert.deepEqual(toPlayback(1805, 1800), { position: 1800, duration: 1800 })
    assert.equal(toPlayback(-1, 100), null)
    assert.equal(toPlayback(10, 0), null)
    assert.equal(toPlayback(Number.NaN, 100), null)
    assert.equal(toPlayback(10, Number.POSITIVE_INFINITY), null)
})

test("only videos and podcasts keep a position", () => {
    assert.equal(keepsPlayback("video"), true)
    assert.equal(keepsPlayback("podcast"), true)
    assert.equal(keepsPlayback("posts"), false)
    assert.equal(keepsPlayback(undefined), false)
})

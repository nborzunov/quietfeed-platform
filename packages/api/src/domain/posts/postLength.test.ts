import assert from "node:assert/strict"
import { test } from "node:test"
import { podcastLength } from "./postLength.js"

test("a podcast's duration is read in each of the forms feeds use", () => {
    const seconds: [string, number | undefined][] = [
        ["01:02:03", 3723],
        ["1:02:03", 3723],
        [" 62:03 ", 3723],
        ["3723", 3723],
        ["3723.6", 3724],
        ["00:00:00", undefined],
        ["0", undefined],
        ["", undefined],
        ["about an hour", undefined],
        ["1:2:3:4", undefined],
        ["-5", undefined],
        ["999999", undefined],
    ]
    for (const [text, expected] of seconds)
        assert.equal(podcastLength(text), expected, text)
})

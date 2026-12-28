import assert from "node:assert/strict"
import { test } from "node:test"
import { parseSearchQuery } from "./searchQuery.js"

const nothing = { words: [], phrases: [], excluded: { words: [], phrases: [] } }

test("the last word is also a beginning while it is being typed", () => {
    assert.deepEqual(parseSearchQuery("  solid batt"), {
        ...nothing,
        words: ["solid"],
        beginning: "batt",
    })
    assert.deepEqual(parseSearchQuery("solid batt "), {
        ...nothing,
        words: ["solid", "batt"],
    })
    assert.deepEqual(parseSearchQuery("solid b"), {
        ...nothing,
        words: ["solid", "b"],
    })
})

test("quotes make a phrase, and an unclosed one runs to the end", () => {
    assert.deepEqual(parseSearchQuery('new "solid state" cells '), {
        ...nothing,
        words: ["new", "cells"],
        phrases: ["solid state"],
    })
    assert.deepEqual(parseSearchQuery('"solid sta'), {
        ...nothing,
        phrases: ["solid sta"],
    })
    // The phrase ended the search, so no word is still being typed.
    assert.deepEqual(parseSearchQuery('new "solid state"'), {
        ...nothing,
        words: ["new"],
        phrases: ["solid state"],
    })
})

test("a minus that starts a word leaves out a word or a phrase", () => {
    assert.deepEqual(
        parseSearchQuery('battery -car -"old news" solid-state '),
        {
            ...nothing,
            words: ["battery", "solid-state"],
            excluded: { words: ["car"], phrases: ["old news"] },
        },
    )
    assert.deepEqual(parseSearchQuery("battery -car"), {
        ...nothing,
        words: ["battery"],
        excluded: { words: ["car"], phrases: [] },
    })
})

test("a search with nothing to look for is null", () => {
    for (const text of ["", "   ", "-car", '-"old news"', '""', "- — … &", '"'])
        assert.equal(parseSearchQuery(text), null, text)
})

test("signs without a letter or a digit are ignored among words", () => {
    assert.deepEqual(parseSearchQuery("cats & dogs - 7 "), {
        ...nothing,
        words: ["cats", "dogs", "7"],
    })
})

test("only the first 200 characters count", () => {
    assert.deepEqual(parseSearchQuery(`${"a".repeat(199)} later`), {
        ...nothing,
        words: ["a".repeat(199)],
    })
})

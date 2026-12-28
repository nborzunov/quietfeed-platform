import assert from "node:assert/strict"
import { test } from "node:test"
import { shortPostText } from "./shortPost.js"

test("a short text is the whole title, with nothing repeated as the snippet", () => {
    assert.deepEqual(shortPostText("saw some cool clouds today"), {
        title: "saw some cool clouds today",
        contentSnippet: "",
    })
})

test("the first line is the title and the rest is the snippet", () => {
    assert.deepEqual(
        shortPostText("Post editing is here!\n\nFive minutes\nafter publish."),
        {
            title: "Post editing is here!",
            contentSnippet: "Five minutes after publish.",
        },
    )
})

test("a long title is trimmed at a word boundary and the snippet carries on", () => {
    const text = "word ".repeat(40).trim()
    const { title, contentSnippet } = shortPostText(text)
    assert.ok(title.length <= 71, title)
    assert.match(title, /^(word )*word…$/)
    assert.match(contentSnippet, /^…(word )*word$/)
    const words = (value: string) => value.match(/word/g)?.length ?? 0
    assert.equal(words(title) + words(contentSnippet), 40)
})

test("a long text without spaces is cut between whole characters", () => {
    const { title } = shortPostText("👩‍👩‍👧".repeat(150))
    assert.equal(title, `${"👩‍👩‍👧".repeat(70)}…`)
})

test("a long snippet is trimmed too", () => {
    const { contentSnippet } = shortPostText(`Hello\n${"more ".repeat(100)}`)
    assert.ok(contentSnippet.length <= 241)
    assert.match(contentSnippet, /more…$/)
})

test("an empty text has no title", () => {
    assert.deepEqual(shortPostText(" \n "), { title: "", contentSnippet: "" })
})

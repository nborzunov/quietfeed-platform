import assert from "node:assert/strict"
import { test } from "node:test"
import { decodeHTML } from "entities"
import { firstPictureIn, htmlSnippet, withoutTags } from "./feedHtml.js"

/*
 * The patterns these functions stand for. They read ordinary text the same,
 * but take a time that grows with the square of a broken one.
 */
const slowPicture = (html: string) => {
    const match = html.match(
        /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i,
    )
    return match?.[1] ?? match?.[2] ?? match?.[3]
}
const slowSnippet = (html: string) =>
    decodeHTML(
        html
            .replace(
                /([^\n])<\/?(h|br|p|ul|ol|li|blockquote|section|table|tr|div)(?:.|\n)*?>([^\n])/gm,
                "$1\n$3",
            )
            .replace(/<(?:.|\n)*?>/gm, ""),
    ).trim()
const slowTags = (html: string) => html.replace(/<[^>]*>/g, "")

const PARTS = [
    "<img",
    "<img ",
    "<IMG ",
    "<imgs ",
    " src",
    " src=",
    " data-src=",
    "src",
    "=",
    "= ",
    '"',
    "'",
    ">",
    "/>",
    "<",
    "</",
    "<p>",
    "<p ",
    "</p>",
    "<br>",
    "<b>",
    "<h1>",
    "<li",
    "\n",
    "\r",
    "\u2028",
    " ",
    "a",
    "https://x.example/a.png",
    "&amp;",
    "&lt;",
    ' alt="I <3 this"',
    ' alt="a > b"',
]

test("random texts read as with the patterns", () => {
    let seed = 1
    const next = (below: number) => {
        seed = (seed * 48_271) % 2_147_483_647
        return seed % below
    }
    for (let run = 0; run < 60_000; run += 1) {
        const html = Array.from(
            { length: 1 + next(14) },
            () => PARTS[next(PARTS.length)],
        ).join("")
        const shown = JSON.stringify(html)
        assert.equal(firstPictureIn(html), slowPicture(html), shown)
        assert.equal(htmlSnippet(html), slowSnippet(html), shown)
        assert.equal(withoutTags(html), slowTags(html), shown)
    }
})

test("broken text of 1 MB is read at once", () => {
    const repeated = (part: string) =>
        part.repeat(Math.ceil(1_000_000 / part.length))
    for (const html of [
        repeated("<img "),
        repeated("<"),
        repeated("<p "),
        `${repeated("<p ")}>\n`,
        `a${repeated("<p>\n")}`,
        `<img ${repeated("a")}`,
        `<img ${repeated("a")}>`,
        `<img ${repeated("src=")}`,
        `<img ${repeated('src="')}`,
        `<img src${repeated(" ")}`,
        repeated("<img src"),
        repeated("<img>"),
        repeated("<\r"),
    ])
        for (const read of [firstPictureIn, htmlSnippet, withoutTags]) {
            const started = performance.now()
            read(html)
            const took = performance.now() - started
            assert.ok(
                took < 3_000,
                `${read.name} took ${Math.round(took)} ms for ${html.slice(0, 20)}`,
            )
        }
})

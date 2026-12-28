import assert from "node:assert/strict"
import { test } from "node:test"
import { youtubeVideo } from "../../domain/sources/youtubeVideo.js"
import { createSourceFetch } from "../rss/sourceTransport.js"
import { youtubeShorts } from "./youtubeShorts.js"

const VIDEO = "hbVNV68LKy4"

function answering(answer: () => Response) {
    const asked: { url: string; method?: string }[] = []
    const check = youtubeShorts(
        createSourceFetch({
            resolveHost: async () => ["142.250.0.1"],
            fetchPage: async (input, init) => {
                asked.push({ url: String(input), method: init?.method })
                return answer()
            },
        }),
    )
    return { check, asked }
}

const redirect = (location: string) => () =>
    new Response(null, { status: 303, headers: { location } })

test("a Short answers at its Shorts address, and any other video leads to its watch page", async () => {
    const short = answering(() => new Response(null))
    assert.equal(await short.check.isShort(VIDEO), true)
    assert.deepEqual(short.asked, [
        { url: `https://www.youtube.com/shorts/${VIDEO}`, method: "HEAD" },
    ])
    const long = answering(redirect(`https://www.youtube.com/watch?v=${VIDEO}`))
    assert.equal(await long.check.isShort(VIDEO), false)
    assert.equal(long.asked.length, 1, "the redirect is the answer")
})

test("anything else says nothing about the video", async () => {
    for (const answer of [
        redirect("https://consent.youtube.com/m?continue=x"),
        redirect("https://accounts.google.com/watch"),
        () => new Response(null, { status: 404 }),
        () => new Response(null, { status: 429 }),
        () => {
            throw new Error("offline")
        },
    ])
        assert.equal(await answering(answer).check.isShort(VIDEO), undefined)
})

test("a link names its video, and a Shorts link settles the format", () => {
    for (const [link, video] of [
        [
            `https://www.youtube.com/shorts/${VIDEO}`,
            { id: VIDEO, linkedAsShort: true },
        ],
        [
            `https://www.youtube.com/watch?v=${VIDEO}&t=1`,
            { id: VIDEO, linkedAsShort: false },
        ],
        [`https://example.com/shorts/${VIDEO}`, null],
        ["https://www.youtube.com/shorts/x", null],
        ["not a link", null],
    ] as const)
        assert.deepEqual(youtubeVideo(link), video)
})

import assert from "node:assert/strict"
import { test } from "node:test"
import { emailImageUrl, kindIconUrl } from "./emailImages.js"

const links = { appUrl: (path: string) => `https://reader.example${path}` }

test("every email template shares one Kind-icon set on the web app", () => {
    assert.equal(
        kindIconUrl("video", links),
        "https://reader.example/email/kind-video.png",
    )
    assert.equal(
        kindIconUrl(null, links),
        "https://reader.example/email/kind-posts.png",
    )
})

test("an email image falls back from the Post to its Source, then to the Kind icon", () => {
    const source = { kind: "podcast" as const }
    assert.equal(
        emailImageUrl(
            { imageUrl: "https://cdn.example/a.jpg", source },
            160,
            links,
        ),
        "https://cdn.example/a.jpg",
    )
    assert.equal(
        emailImageUrl(
            { source: { ...source, imageUrl: "https://cdn.example/s.jpg" } },
            160,
            links,
        ),
        "https://cdn.example/s.jpg",
    )
    assert.equal(
        emailImageUrl({ source }, 160, links),
        "https://reader.example/email/kind-podcast.png",
    )
    assert.equal(
        emailImageUrl(
            { imageUrl: "javascript:alert(1)", kind: "video" },
            160,
            links,
        ),
        "https://reader.example/email/kind-video.png",
    )
})

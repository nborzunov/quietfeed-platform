import assert from "node:assert/strict"
import { test } from "node:test"
import { neighbourLinks, youtubeFeedLink } from "./sourceLink.js"

test("Sources of one service are neighbours; sites and Mastodon servers have none", () => {
    const services = [
        ["https://www.youtube.com/feeds/videos.xml?channel_id=UCabc"],
        ["https://open.spotify.com/show/abc"],
        ["https://bsky.app/profile/did:plc:abc"],
        ["https://t.me/s/telegram"],
        ["https://api.soundcloud.com/users/2976616"],
        ["https://ghostly.bandcamp.com/music"],
        ["https://vimeo.com/user469120"],
        ["https://medium.com/feed/@one", "https://one.medium.com/feed"],
        ["https://api.twitch.tv/helix/users?id=12826"],
    ]
    const found = services.map(([first, ...others]) => {
        const links = neighbourLinks(first!)
        assert.ok(links, first)
        for (const other of others) assert.equal(neighbourLinks(other), links)
        return links
    })
    assert.equal(new Set(found).size, services.length)
    for (const link of [
        "https://example.com/feed",
        "https://mastodon.social/api/v1/accounts/13179",
    ])
        assert.equal(neighbourLinks(link), undefined, link)
})

test("playlists and Medium links stored over http have neighbours too", () => {
    assert.equal(
        neighbourLinks(
            "https://www.youtube.com/feeds/videos.xml?playlist_id=PL1",
        ),
        neighbourLinks(youtubeFeedLink("UCabc")),
    )
    for (const link of [
        "http://medium.com/feed/tag/art",
        "http://one.medium.com/feed",
    ])
        assert.equal(
            neighbourLinks(link),
            neighbourLinks("https://medium.com/feed/@one"),
        )
})

import assert from "node:assert/strict"
import { test } from "node:test"
import { RssFeedFetcher } from "../rss/rssFeedFetcher.js"

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
  <title>Brett Codes</title>
  <entry>
    <id>yt:video:C0GdnnJ7uTs</id>
    <yt:videoId>C0GdnnJ7uTs</yt:videoId>
    <title>How to reconnect with coding if you're feeling disillusioned</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=C0GdnnJ7uTs"/>
    <published>2026-11-05T13:34:34+00:00</published>
    <media:group>
      <media:description>project ideas</media:description>
    </media:group>
  </entry>
</feed>`

test("a youtube feed is a video source", async () => {
    const reader = new RssFeedFetcher(async () => new Response(xml))
    const feed = await reader.fetch(
        "https://www.youtube.com/feeds/videos.xml?channel_id=UCQXaIyeRqHjK9EK41b8J3yQ",
        {
            existingSourceImageUrl:
                "https://yt3.googleusercontent.com/channel-avatar",
        },
    )
    assert.equal(feed.kind, "video")
    assert.equal(feed.title, "Brett Codes")
    assert.equal(feed.items.length, 1)
    assert.equal(
        feed.imageUrl,
        "https://yt3.googleusercontent.com/channel-avatar",
    )
    const expected = {
        id: "C0GdnnJ7uTs",
        title: "How to reconnect with coding if you're feeling disillusioned",
        link: "https://www.youtube.com/watch?v=C0GdnnJ7uTs",
        pubDate: "2026-11-05T13:34:34.000Z",
        content: "project ideas",
        contentSnippet: "project ideas",
        summary: "project ideas",
        imageUrl: "https://i.ytimg.com/vi/C0GdnnJ7uTs/mqdefault.jpg",
    }
    for (const key of Object.keys(expected) as (keyof typeof expected)[]) {
        assert.equal(feed.items[0]?.[key], expected[key])
    }
})

test("a channel's feed the parser crashes on does not make the next one fail", async () => {
    const link =
        "https://www.youtube.com/feeds/videos.xml?channel_id=UCQXaIyeRqHjK9EK41b8J3yQ"
    const read = (body: string) =>
        new RssFeedFetcher(async () => new Response(body)).fetch(link, {
            existingSourceImageUrl:
                "https://yt3.googleusercontent.com/channel-avatar",
        })
    const broken = xml.replace(
        /<title>How[^<]*<\/title>/,
        "<title><_/></title>",
    )
    for (let round = 0; round < 3; round += 1) {
        await assert.rejects(read(broken))
        assert.equal((await read(xml)).items.length, 1)
    }
})

test("a playlist's Posts are its own, with its title and its owner's picture", async () => {
    const list = "PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab"
    const avatar = "https://yt3.googleusercontent.com/owner"
    const reader = new RssFeedFetcher(async (input) =>
        String(input).includes("/channel/UCYO_jab_esuFRV4b17AJtAw")
            ? new Response(`<meta property="og:image" content="${avatar}">`)
            : new Response(
                  xml.replace(
                      "<title>Brett Codes</title>",
                      "<yt:channelId>UCYO_jab_esuFRV4b17AJtAw</yt:channelId><title>Linear algebra</title>",
                  ),
              ),
    )
    const feed = await reader.fetch(
        `https://www.youtube.com/feeds/videos.xml?playlist_id=${list}`,
    )
    assert.equal(feed.kind, "video")
    assert.equal(feed.title, "Linear algebra")
    assert.equal(feed.imageUrl, avatar)
    assert.equal(feed.items[0]?.id, `youtube:${list}/C0GdnnJ7uTs`)
    assert.equal(
        feed.items[0]?.link,
        "https://www.youtube.com/watch?v=C0GdnnJ7uTs",
    )
})

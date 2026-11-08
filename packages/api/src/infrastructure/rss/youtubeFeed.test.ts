import assert from "node:assert/strict"
import { test } from "node:test"
import { parseYoutube } from "./youtubeFeed.js"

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
    const fetchedAt = new Date("2026-11-08T12:00:00Z")
    const feed = await parseYoutube(xml, fetchedAt)
    assert.equal(feed.kind, "video")
    assert.equal(feed.title, "Brett Codes")
    assert.equal(feed.fetchedAt, fetchedAt)
    assert.deepEqual(feed.items, [{
        id: "C0GdnnJ7uTs",
        title: "How to reconnect with coding if you're feeling disillusioned",
        link: "https://www.youtube.com/watch?v=C0GdnnJ7uTs",
        pubDate: "2026-11-05T13:34:34.000Z",
        content: "project ideas",
        contentSnippet: "project ideas",
        summary: "project ideas",
    }])
})

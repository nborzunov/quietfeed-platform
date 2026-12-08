/**
 * Records the Data API responses the YouTubeOlderPosts tests replay:
 * `YOUTUBE_API_KEY=… tsx src/infrastructure/youtube/recordResponses.ts <channel id>`.
 * Writes channels.json and the first two uploads pages into ./responses.
 * The key goes only in the request URL, never into a file.
 */
import { writeFile } from "node:fs/promises"
import { YOUTUBE_API_BASE } from "./youtubeOlderPosts.js"

const key = process.env.YOUTUBE_API_KEY
const channelId = process.argv[2]
if (!key || !channelId) {
    console.error("Usage: YOUTUBE_API_KEY=… recordResponses.ts <channel id>")
    process.exit(1)
}

async function get(resource: string, query: Record<string, string>) {
    const url = new URL(`${YOUTUBE_API_BASE}/${resource}`)
    for (const [name, value] of Object.entries(query))
        url.searchParams.set(name, value)
    url.searchParams.set("key", key!)
    const response = await fetch(url)
    const body = (await response.json()) as Record<string, unknown>
    if (!response.ok) throw new Error(`${resource}: ${response.status}`)
    return body
}

async function save(name: string, body: unknown) {
    const path = new URL(`./responses/${name}`, import.meta.url)
    await writeFile(path, `${JSON.stringify(body, null, 2)}\n`)
    console.log(`wrote ${name}`)
}

const channels = await get("channels", {
    part: "contentDetails",
    id: channelId,
})
await save("channels.json", channels)
const items = channels.items as
    { contentDetails: { relatedPlaylists: { uploads: string } } }[] | undefined
const playlistId = items?.[0]?.contentDetails.relatedPlaylists.uploads
if (!playlistId) throw new Error("The channel has no uploads playlist")
const page = (pageToken?: string) =>
    get("playlistItems", {
        part: "snippet,contentDetails",
        playlistId,
        maxResults: "50",
        ...(pageToken ? { pageToken } : {}),
    })
const first = await page()
await save("playlist-page-1.json", first)
if (typeof first.nextPageToken === "string")
    await save("playlist-page-2.json", await page(first.nextPageToken))
